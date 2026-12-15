/**
 * beta.32 lane L3b: on Windows, the first start of a tab
 * Resume restored at the app's start, asked while the FIRST reading of the
 * PowerShell profile runs (login-env.ts), is held by pty:spawn as a prepared
 * spawn until that reading ends, bounded (PROFILE_FIRST_READ_WAIT_MS), and
 * then starts directly with it. Without the hold that start has no reading and
 * goes through PowerShell for the tab's whole life (PROFILE_NOT_READ_YET).
 *
 * Only a start that would go direct is held: the switch "Start in PowerShell"
 * off and a native claude.exe (claude-direct-launch.ts claudeStartWay). With
 * the switch on, or an npm claude.cmd, a start goes through PowerShell
 * whatever the reading says, so it waits for nothing. A start whose Claude
 * Code is not known yet waits for the start's look for it, and is asked again
 * once that has answered. A new tab, a later start of a restored tab, a
 * terminal-only tab, a tab a session the update kept waits for (its start
 * takes that session over and makes no PowerShell decision), a start whose
 * Claude Code is not known and no look for it runs, and any start with no
 * first reading under way are never held for it.
 *
 * Driven through the REAL pty:spawn, pty:kill and pty:tabsRestored handlers on
 * a fake ipcMain, with the REAL reading (login-env.ts, its world faked through
 * its test seam: no PowerShell runs), the REAL answer about Claude Code
 * (claude-cli-probe.ts, seeded through its own record) and the REAL launch rule
 * (claudeStartWay, asked at the spawn for what the launch would do then).
 * pty-manager is faked (a Set of session ids with a PTY, one of spawns it is
 * still preparing, as pty-manager's preparations behave), so nothing spawns.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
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
/** What the launch's own rule says at each spawn (set once the modules are loaded). */
let wayAtSpawn: () => unknown = () => null
const ways: unknown[] = []
const spawnPty = vi.fn((_win: unknown, sid: string, _o: unknown) => { live.add(sid); ways.push(wayAtSpawn()) })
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
}))
// No session folders to make owner-only ahead: that hold is its own test's.
vi.mock('../../../src/main/spawn-folders-ahead', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/spawn-folders-ahead')>()),
  spawnFoldersWantHardeningAhead: () => false,
}))
// The tabs a session the update kept waits for (kept-launches.ts keptForItsTab).
const kept = vi.hoisted(() => new Set<string>())
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()),
  keptForItsTab: (id: string) => kept.has(id),
}))
const logInfo = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo, logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
// The app's settings as the launch reads them: the switch "Start in PowerShell".
const settings = vi.hoisted(() => ({ startClaudeInPowerShell: false }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: (key: string) => (key === 'settings' ? { ...settings } : null) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null }) }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => false,
}))
// The start's look for Claude Code (claude-start-lookup.ts): pending while
// `pending`, answered when the test opens its gate.
const lookup = vi.hoisted(() => ({ pending: false, settled: Promise.resolve() as Promise<void>, open: () => {} }))
vi.mock('../../../src/main/providers/claude/start-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/start-lookup')>()),
  claudeStartLookupPending: () => lookup.pending,
  awaitClaudeStartLookup: () => lookup.settled,
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { _configureLoginEnvForTest, profileForLaunch, profileReadPending, PROFILE_FIRST_READ_WAIT_MS, PROFILE_NOT_READ_YET } = await import('../../../src/main/login-env')
type ProfileCapture = import('../../../src/main/login-env').ProfileCapture
const { recordClaudeOnWindows, _resetClaudeWindowsLookupForTest } = await import('../../../src/main/claude-cli-probe')
const { claudeStartWay, CLAUDE_NOT_NATIVE, START_IN_POWERSHELL_ON } = await import('../../../src/main/providers/claude/direct-launch')
const { windowsEnvValue } = await import('../../../src/main/windows-programs')

/** The app's window as trusted-sender.ts reads it, so pty:tabsRestored is heard. */
const mainFrame = { name: 'the app window main frame' }
const webContents = { mainFrame, send: vi.fn() }
registerPtyHandlers(() => ({ isDestroyed: () => false, webContents }) as never)
const FROM_APP = { sender: webContents, senderFrame: mainFrame }
// Claude Code says its accounts sign in in a tab on this computer
// (SessionProvider.localSignInTab, asked by local-sign-in-tab.ts), so the real
// rule makes the sign-in tab below a Claude Code launch, as it is in the app.
const { registerProvider } = await import('../../../src/main/providers/core')
registerProvider({ id: 'claude', localSignInTab: true } as unknown as Parameters<typeof registerProvider>[0])
const spawn = handlers.get('pty:spawn')!
const kill = handlers.get('pty:kill')!
const tabsRestored = handlers.get('pty:tabsRestored')!

const CLAUDE_EXE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'
const CLAUDE_CMD = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd'
/** The launch's own rule at the spawn: which way it starts, and with what reading. */
let claudeAtSpawn = CLAUDE_EXE
wayAtSpawn = () => claudeStartWay({ platform: 'win32', claudeBin: claudeAtSpawn, startInPowerShell: settings.startClaudeInPowerShell })

const LOCAL = { cwd: 'C:/w' }
let nextId = 0
const newId = (): string => `ab${String(++nextId).padStart(4, '0')}cdef0123456789abcd`
/** Resume restored these tabs (the renderer's pty:tabsRestored, from the app's window). */
const restore = (...ids: string[]): void => { tabsRestored(FROM_APP, ids.map((id) => ({ id, cwd: 'C:/w' }))) }
/** The answer the launch reads about Claude Code (claude-cli-probe.ts), as a walk of this PATH keeps it. */
const claudeFound = (bin: string): void => {
  recordClaudeOnWindows(windowsEnvValue(process.env, 'PATH') ?? '', bin, Date.now())
  claudeAtSpawn = bin
}

const outcome = async (p: unknown): Promise<string> => {
  try {
    const r = await p as { refused?: { code?: string }; started?: boolean } | undefined
    return r?.refused?.code ?? (r?.started === false ? 'not-started' : 'started')
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }
}
const settleAllButTheGate = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }
/** The start's look for Claude Code still running, answered only when the test opens its gate. */
function holdTheLookup(): void {
  lookup.pending = true
  lookup.settled = new Promise<void>((resolve) => {
    lookup.open = () => { lookup.pending = false; resolve() }
  })
}

const USER_PROFILE = 'C:\\Users\\someone\\Documents\\WindowsPowerShell\\Microsoft.PowerShell_profile.ps1'
/** What the profile changes: one PATH folder in front. */
const READ_OK: ProfileCapture = { ok: true, startedWith: { Path: 'C:\\Windows' }, after: new Map([['PATH', { name: 'Path', value: 'D:\\tools;C:\\Windows' }]]) }
let releaseReading: ((c: ProfileCapture) => void) | null = null
/** The first reading of the profile, begun as main's start begins it, and
 *  answered only when the test releases it (or never). No PowerShell runs. */
async function beginTheFirstReading(): Promise<void> {
  releaseReading = null
  const capture = vi.fn(() => new Promise<ProfileCapture>((r) => { releaseReading = r }))
  _configureLoginEnvForTest({
    env: () => ({ SystemRoot: 'C:\\Windows' }),
    documents: () => 'C:\\Users\\someone\\Documents',
    look: async (f: string) => (f === USER_PROFILE ? { kind: 'file', size: 10, mtimeMs: 1 } : { kind: 'missing' }),
    capture,
  })
  profileForLaunch()
  await vi.waitFor(() => expect(capture).toHaveBeenCalledTimes(1))
  expect(profileReadPending()).toBe(true)
}
const heldLine = (sid: string): string | undefined => logInfo.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith(`[spawn] Session ${sid}: held `) && l.includes('the first read of the PowerShell profile'))

beforeEach(() => {
  live.clear(); pending.clear(); ways.length = 0; kept.clear()
  spawnPty.mockClear(); beginSpawnPreparation.mockClear(); logInfo.mockClear()
  settings.startClaudeInPowerShell = false
  lookup.pending = false
  lookup.settled = Promise.resolve()
  lookup.open = () => {}
  _resetClaudeWindowsLookupForTest()
  claudeAtSpawn = CLAUDE_EXE
})
// A reading a case left running is dropped with its world, never answered: its
// late answer would write the module's state after the reset.
afterEach(() => {
  vi.useRealTimers()
  _configureLoginEnvForTest(null)
})

describe('the first start of a tab restored at the app\'s start, while the profile\'s first reading runs', () => {
  // Mutations to prove this can fail: decide holdForProfileRead false; or
  // drop its wait (the holds.push of the reading).
  it('a native claude.exe with the switch off: held as a prepared spawn until the reading ends, then starts directly with that reading', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const S = newId()
    restore(S)
    const started = outcome(spawn({}, S, LOCAL))
    await settleAllButTheGate()
    expect(spawnPty, 'no spawn while the reading runs').not.toHaveBeenCalled()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    expect(pending.has(S)).toBe(true)
    releaseReading!(READ_OK)
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(ways[0], 'at its spawn the launch starts directly, with the reading').toMatchObject({ direct: true, reading: { changes: [{ upper: 'PATH', value: 'D:\\tools;C:\\Windows' }] } })
  })

  // Mutation to prove this can fail: wait without holding the launch as a prepared spawn.
  it('a close of the tab while it waits starts nothing', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const S = newId()
    restore(S)
    const started = outcome(spawn({}, S, LOCAL))
    await settleAllButTheGate()
    kill({}, S)
    releaseReading!(READ_OK)
    expect(await started).toBe('not-started')
    expect(spawnPty).not.toHaveBeenCalled()
  })

  // Mutation to prove this can fail: await the reading with no bound (or a longer one).
  it('a reading that never ends: the hold lets go at its bound, the tab still starts (through PowerShell, as D27 says), and the log says the reading was still pending', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const S = newId()
    restore(S)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const started = outcome(spawn({}, S, LOCAL))
    await settleAllButTheGate()
    vi.advanceTimersByTime(PROFILE_FIRST_READ_WAIT_MS - 1)
    await settleAllButTheGate()
    expect(spawnPty, 'still held a moment before the bound').not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(profileReadPending(), 'the reading itself still runs').toBe(true)
    expect(ways[0]).toEqual({ direct: false, why: PROFILE_NOT_READ_YET })
    expect(heldLine(S)).toMatch(/\(still pending when the wait ended\)$/)
  })

  // Mutation to prove this can fail: drop the rule asked again in the hold
  // (`if (claudeStartWouldGoDirect() !== true) return`).
  it('its Claude Code not known yet: held for the start\'s look for it, then a claude.cmd it names starts at once, waiting for no reading', async () => {
    await beginTheFirstReading()
    holdTheLookup()
    const S = newId()
    restore(S)
    const started = outcome(spawn({}, S, LOCAL))
    await settleAllButTheGate()
    expect(beginSpawnPreparation, 'held, for the look').toHaveBeenCalledTimes(1)
    expect(spawnPty).not.toHaveBeenCalled()
    claudeFound(CLAUDE_CMD)
    lookup.open()
    expect(await started).toBe('started')
    expect(profileReadPending(), 'started while the reading still runs').toBe(true)
    expect(ways[0]).toEqual({ direct: false, why: CLAUDE_NOT_NATIVE })
    expect(heldLine(S), 'never held for the reading').toBeUndefined()
  })

  it('its Claude Code not known yet: held for the look, then a claude.exe it names waits for the reading and starts directly with it', async () => {
    await beginTheFirstReading()
    holdTheLookup()
    const S = newId()
    restore(S)
    const started = outcome(spawn({}, S, LOCAL))
    await settleAllButTheGate()
    claudeFound(CLAUDE_EXE)
    lookup.open()
    await settleAllButTheGate()
    expect(spawnPty, 'no spawn while the reading runs').not.toHaveBeenCalled()
    releaseReading!(READ_OK)
    expect(await started).toBe('started')
    expect(ways[0]).toMatchObject({ direct: true, reading: { changes: [{ upper: 'PATH' }] } })
  })
})

describe('what the profile\'s first reading does not hold', () => {
  /** A start that is not held: it starts in the same turn, with no prepared spawn, while the reading still runs. */
  async function startsAtOnce(sid: string, options: Record<string, unknown>, label: string): Promise<void> {
    const started = outcome(spawn({}, sid, options))
    await settleAllButTheGate()
    expect(live.has(sid), `${label}: started while the reading runs`).toBe(true)
    expect(beginSpawnPreparation.mock.calls.some(([, s]) => s === sid), `${label}: held`).toBe(false)
    expect(await started, label).toBe('started')
    expect(profileReadPending(), `${label}: the reading still runs`).toBe(true)
  }

  // Mutation to prove this can fail: hold every restored start (drop claudeStartWouldGoDirect).
  it('with the switch "Start in PowerShell" on, a restored tab starts at once, through PowerShell', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    settings.startClaudeInPowerShell = true
    const S = newId()
    restore(S)
    await startsAtOnce(S, LOCAL, 'switch on')
    expect(ways[0]).toEqual({ direct: false, why: START_IN_POWERSHELL_ON })
  })

  // Mutation to prove this can fail: hold every restored start (drop claudeStartWouldGoDirect).
  it('an npm install (claude.cmd): a restored tab starts at once, through PowerShell', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_CMD)
    const S = newId()
    restore(S)
    await startsAtOnce(S, LOCAL, 'claude.cmd')
    expect(ways[0]).toEqual({ direct: false, why: CLAUDE_NOT_NATIVE })
  })

  // Mutation to prove this can fail: hold every start (drop restoredStart).
  it('a new tab, and a later start of a restored tab (a Restart, or a start after a close), start at once', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    await startsAtOnce(newId(), LOCAL, 'a new tab')
    // A restored tab's first start takes the mark (here with the switch on, so
    // it is not held), and its Restart is not held either.
    const R = newId()
    restore(R)
    settings.startClaudeInPowerShell = true
    await startsAtOnce(R, LOCAL, 'first start, switch on')
    settings.startClaudeInPowerShell = false
    kill({}, R, 'restart')
    await startsAtOnce(R, LOCAL, 'its Restart')
    // A restored tab closed before its first start, then started.
    const C = newId()
    restore(C)
    kill({}, C)
    await startsAtOnce(C, LOCAL, 'started after a close')
  })

  // Mutation to prove this can fail: take the restored mark with `.has`, not
  // `.delete`, at the spawn (the mark would stay after the first start, and
  // pty:kill is not what is under test here: nothing kills the tab).
  it('a second start of a restored tab with no close between (the process ended by itself) is not held: the mark goes at its first start', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const R = newId()
    restore(R)
    settings.startClaudeInPowerShell = true
    await startsAtOnce(R, LOCAL, 'first start, switch on')
    // Its process ends on its own: no pty:kill reaches main.
    live.delete(R)
    settings.startClaudeInPowerShell = false
    await startsAtOnce(R, LOCAL, 'second start, no close between')
    expect(ways[1], 'at its second spawn the launch has no reading yet and goes through PowerShell').toEqual({ direct: false, why: PROFILE_NOT_READ_YET })
  })

  // Mutations to prove this can fail: drop `!keptForItsTab(sessionId)` from the
  // decision (the start would be a prepared spawn for nothing).
  it('a restored tab a session the update kept waits for starts at once (it takes that session over), with the reading still running', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const K = newId()
    restore(K)
    kept.add(K)
    await startsAtOnce(K, LOCAL, 'a kept session waits for it')
  })

  // Mutation to prove this can fail: drop `|| keptForItsTab(sessionId)` from the
  // rule asked again after the look for Claude Code.
  it('its Claude Code not known yet, and a session the update kept now waits for the tab: after the look it starts at once, waiting for no reading', async () => {
    await beginTheFirstReading()
    holdTheLookup()
    const K = newId()
    restore(K)
    const started = outcome(spawn({}, K, LOCAL))
    await settleAllButTheGate()
    expect(beginSpawnPreparation, 'held, for the look').toHaveBeenCalledTimes(1)
    kept.add(K)
    claudeFound(CLAUDE_EXE)
    lookup.open()
    await settleAllButTheGate()
    expect(live.has(K), 'started while the reading runs').toBe(true)
    expect(await started).toBe('started')
    expect(profileReadPending()).toBe(true)
    expect(heldLine(K), 'never held for the reading').toBeUndefined()
  })

  // Mutation to prove this can fail: decide `!== false` (an answer not known
  // yet is held even when no look for Claude Code runs).
  it('its Claude Code not known and no look for it under way: a restored tab starts at once, as a spawn held for nothing', async () => {
    await beginTheFirstReading()
    const S = newId()
    restore(S)
    await startsAtOnce(S, LOCAL, 'not known, no look')
  })

  // Mutation to prove this can fail: decide on localClaudeLaunch, not
  // startWritesSpawnFolders (the sign-in tab is the one launch that decides:
  // a Claude Code launch, yet terminal-only, starting no session).
  it('a restored terminal-only tab and a sign-in tab start at once', async () => {
    await beginTheFirstReading()
    claudeFound(CLAUDE_EXE)
    const T = newId()
    restore(T)
    await startsAtOnce(T, { cwd: 'C:/w', shellOnly: true }, 'terminal-only')
    const I = newId()
    restore(I)
    await startsAtOnce(I, { cwd: 'C:/w', shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1' }, 'sign-in tab')
  })

  it('with no first reading under way (none begun, or it has ended), a restored tab starts at once', async () => {
    claudeFound(CLAUDE_EXE)
    _configureLoginEnvForTest(null)
    const A = newId()
    restore(A)
    expect(await outcome(spawn({}, A, LOCAL))).toBe('started')
    await beginTheFirstReading()
    releaseReading!(READ_OK)
    await vi.waitFor(() => expect(profileReadPending()).toBe(false))
    const B = newId()
    restore(B)
    expect(await outcome(spawn({}, B, LOCAL))).toBe('started')
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
    expect(ways[1], 'with the reading in hand it starts directly').toMatchObject({ direct: true })
  })
})
