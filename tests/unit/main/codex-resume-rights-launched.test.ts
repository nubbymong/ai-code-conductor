/**
 * 2.1.3-beta.42 (#852): what pty:spawn answers it launched a Codex run with,
 * where the window asked that a resumed conversation go on as Standard
 * (codexOptions.resumePermissions, a tab leaving Unrestricted): Standard when
 * this launch resumed a conversation here, the chosen preset when it resumed
 * none or may only have taken over a session that was kept. The real handler
 * on a fake ipcMain (pty-manager faked, so nothing spawns; the mocks are
 * codex-extra-args-launch.test.ts's).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
// What main holds after the spawn: the conversation the launch resumed, and whether a session was kept for the tab.
const main = vi.hoisted(() => ({ kept: undefined as { uuid: string; cwd: string } | undefined, keptForTab: false }))
vi.mock('../../../src/main/sessions/kept-launches', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/sessions/kept-launches')>()),
  keptForItsTab: () => main.keptForTab,
}))
const beginSpawnPreparation = vi.fn((win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: () => ({ launchClaude: vi.fn() }), endSshRemote: vi.fn(),
  beginSpawnPreparation, holdsCodexLaunchLease: () => false, codexLaunchLeaseTaken: () => false,
  isSessionWritable: () => false,
  // P3.13: no session is held here (the one-at-a-time rule has its own files).
  isSessionLiveOrStarting: () => false,
  getKeptCodexConversationSource: () => undefined,
  getKeptCodexConversation: () => main.kept,
  codexRunEnded: async () => true,
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
const logInfo = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/debug-logger', () => ({ logInfo, logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => false, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => 'pw' }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
const lease = { release: vi.fn() }
const prepareLaunch = vi.fn(async () => ({ ok: true, lease, binding: {}, realmOnly: false, home: 'C:/res/r1', executable: 'C:/proven/codex.exe', env: {}, sessionsDir: 'C:/res/r1/sessions' }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, prepareLaunch }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
const launch = (codexOptions: Record<string, unknown>) => spawn({}, SID, { cwd: 'C:/w', provider: 'codex', codexOptions }) as Promise<{ launched?: { codexPreset?: string }; keptAtStart?: boolean }>
const LEAVING = { permissionsPreset: 'default', resumePermissions: 'standard' }
const CONVERSATION = { uuid: '019dd000-0001-7000-8000-0000000000c3', cwd: 'C:/w' }

beforeEach(() => { spawnPty.mockClear(); main.kept = undefined; main.keptForTab = false })

describe('what a start that leaves Unrestricted answers', () => {
  it('passes the request to the launch', async () => {
    await launch(LEAVING)
    expect(spawnPty.mock.calls[0][2].codexOptions).toEqual(LEAVING)
  })

  it('Standard when the launch resumed a conversation', async () => {
    spawnPty.mockImplementationOnce(() => { main.kept = CONVERSATION })
    expect((await launch(LEAVING)).launched).toEqual({ codexPreset: 'standard' })
  })

  it('Default when it resumed none', async () => {
    expect((await launch(LEAVING)).launched).toEqual({ codexPreset: 'default' })
  })

  it('Default when a session was kept for the tab: nothing was launched with it', async () => {
    main.kept = CONVERSATION
    main.keptForTab = true
    const answer = await launch(LEAVING)
    expect(answer.keptAtStart).toBe(true)
    expect(answer.launched).toEqual({ codexPreset: 'default' })
  })

  it('the chosen preset where nothing was asked, or the start names its own', async () => {
    main.kept = CONVERSATION
    expect((await launch({ permissionsPreset: 'default' })).launched).toEqual({ codexPreset: 'default' })
    expect((await launch({ ...LEAVING, permissionsPreset: 'unrestricted' })).launched).toEqual({ codexPreset: 'unrestricted' })
  })
})
