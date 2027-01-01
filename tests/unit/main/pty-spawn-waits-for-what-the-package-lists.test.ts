/**
 * pty:spawn waits for what the tab's own package lists
 * (SessionProvider.startWaits), and for nothing of another's. With Kite, the
 * made-up assistant of tests/fixtures/third-harness, registered beside Claude
 * Code: a Kite tab is held while Kite's one wait is pending and starts once it
 * has ended, and Claude Code's look at the app's start, pending all along, is
 * never asked for it. A restored Kite tab is asked about the shell profile's
 * first reading too, by its own package (SessionProvider.startsWithoutShell).
 *
 * Driven through the REAL pty:spawn handler on a fake ipcMain; pty-manager is
 * faked, so nothing spawns. The one thing changed for Kite is the app's list of
 * ids (src/shared/providers/ids.ts), opened to it before anything reads it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  /** Ids the app's id list is opened to, beside its own. */
  opened: [] as string[],
  /** The app's id list as the mock hands it out: one array, added to in place. */
  ids: [] as string[],
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => h.opened.includes(v as string)
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})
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
// Claude Code's look at the app's start: pending for the whole file, and each
// wait for it recorded.
const claude = vi.hoisted(() => ({ asked: 0 }))
vi.mock('../../../src/main/providers/claude/start-lookup', () => ({
  CLAUDE_START_LOOKUP_WAIT_MS: 15_000,
  claudeStartLookupPending: () => true,
  awaitClaudeStartLookup: () => { claude.asked++; return new Promise<void>(() => {}) },
  claudeStartLookupSettled: () => new Promise<void>(() => {}),
}))
vi.mock('../../../src/main/script-folders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/script-folders')>()),
  scriptFoldersPending: () => false,
  awaitScriptFolders: () => Promise.resolve(),
}))
// The first reading of the shell profile: under way while `pending`, ended
// when the test opens it. Nothing is read.
const profile = vi.hoisted(() => ({ pending: false, read: Promise.resolve() as Promise<void>, open: () => {} }))
vi.mock('../../../src/main/login-env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-env')>()),
  profileReadPending: () => profile.pending,
  awaitProfileRead: () => profile.read,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, localLaunchRefusal: () => null, snapshot: () => ({ accounts: [] }) }),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => false,
  startProfileStepsSettled: () => Promise.resolve(),
}))

const { KITE_ID, kitePackage } = await import('../../fixtures/third-harness/main')
h.opened.push(KITE_ID)
h.ids.push(KITE_ID)

/** Kite's one wait, ended when the test opens it; `direct`, what its package
 *  answers about a start with no shell. */
const kite = { pending: false, open: () => {}, settled: Promise.resolve() as Promise<void>, direct: false }
function holdKite(): void {
  kite.pending = true
  kite.settled = new Promise<void>((resolve) => { kite.open = () => { kite.pending = false; resolve() } })
}

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { registerProvider } = await import('../../../src/main/providers/core')
;(await import('../../helpers/claude-start-members')).registerClaudeStartMembers()
registerProvider({
  ...kitePackage.session,
  startWaits: () => [{ hold: "Kite's own look", pending: () => kite.pending, wait: () => kite.settled }],
  startsWithoutShell: () => kite.direct,
})
/** The app's window as trusted-sender.ts reads it, so pty:tabsRestored is heard. */
const mainFrame = { name: 'the app window main frame' }
const webContents = { mainFrame, send: vi.fn() }
registerPtyHandlers(() => ({ isDestroyed: () => false, webContents }) as never)
const spawn = handlers.get('pty:spawn')!
/** Resume restored this tab (the renderer's pty:tabsRestored, from the app's window). */
const restore = (id: string): void => { handlers.get('pty:tabsRestored')!({ sender: webContents, senderFrame: mainFrame }, [{ id, cwd: 'C:/w' }]) }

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
const unheld = (p: unknown): Promise<string> => Promise.race([outcome(p), settleAllButTheGate().then(() => 'still waiting')])

beforeEach(() => {
  live.clear(); pending.clear()
  spawnPty.mockClear(); beginSpawnPreparation.mockClear()
  claude.asked = 0
  kite.pending = false
  kite.settled = Promise.resolve()
  kite.open = () => {}
  kite.direct = false
  profile.pending = false
  profile.read = Promise.resolve()
  profile.open = () => {}
})
afterEach(() => { kite.open() })

describe('a Kite tab, with Claude Code\'s look at the app\'s start still running', () => {
  // Mutation to prove this can fail: ask Claude Code's waits for every tab, or
  // none for a tab that is not Claude Code's.
  it('is held for what Kite lists, and starts once that has ended, with nothing of Claude Code asked', async () => {
    holdKite()
    const started = outcome(spawn({}, S, { cwd: 'C:/w', provider: KITE_ID }))
    await settleAllButTheGate()
    expect(spawnPty, 'held while Kite\'s wait is pending').not.toHaveBeenCalled()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    kite.open()
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(claude.asked).toBe(0)
  })

  it('starts at once when Kite has nothing pending', async () => {
    expect(await unheld(spawn({}, S, { cwd: 'C:/w', provider: KITE_ID }))).toBe('started')
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
    expect(claude.asked).toBe(0)
  })
})

describe('a restored Kite tab, while the shell profile\'s first reading runs', () => {
  const beginTheReading = (): void => {
    profile.pending = true
    profile.read = new Promise<void>((resolve) => { profile.open = () => { profile.pending = false; resolve() } })
  }

  // Mutation to prove this can fail: ask only about a Claude Code session's start.
  it('whose package says it starts with no shell is held for that reading, and starts once it has ended', async () => {
    kite.direct = true
    beginTheReading()
    restore(S)
    const started = outcome(spawn({}, S, { cwd: 'C:/w', provider: KITE_ID }))
    await settleAllButTheGate()
    expect(spawnPty, 'held while the reading runs').not.toHaveBeenCalled()
    expect(beginSpawnPreparation).toHaveBeenCalledTimes(1)
    profile.open()
    expect(await started).toBe('started')
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  // Mutation to prove this can fail: hold every restored start while the reading runs.
  it('whose package says it goes through a shell starts at once', async () => {
    beginTheReading()
    restore(S)
    expect(await unheld(spawn({}, S, { cwd: 'C:/w', provider: KITE_ID }))).toBe('started')
    expect(beginSpawnPreparation).not.toHaveBeenCalled()
  })
})
