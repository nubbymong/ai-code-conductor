/**
 * The spawn request's door, the second half: the harness's own fields.
 *
 * pty:spawn checks a request in two steps. The shared schema holds what every
 * harness shares (spawnOptionsSchema), and then each registered package takes
 * the fields it owns out of the request and checks them with its own schema
 * (requestPartProblems, SessionProvider.spawnPart). The helper the other tests
 * use to parse a request (tests/helpers/spawn-door.ts) runs both steps itself,
 * so a handler that stopped calling the second would leave every one of those
 * tests green. These cases go through the REAL pty:spawn handler on a fake
 * ipcMain, with the real packages registered, so removing the second step
 * fails here: each refusal below happens only in a package's own schema.
 *
 * pty-manager is faked (nothing starts), and so is everything the handler
 * reads after the door that the cases do not need.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'

// The Ask Conductor mod's look-ahead writes under the resources folder; nothing is written here.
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
const spawnPty = vi.fn()
const beginSpawnPreparation = vi.fn((win: unknown, sid: string) => ({ current: true, spawn: (o: unknown) => spawnPty(win, sid, o), abandon: vi.fn() }))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: () => ({ launchClaude: vi.fn(), runPostCommand: vi.fn() }), endSshRemote: vi.fn(),
  beginSpawnPreparation, isSessionWritable: () => false, isSessionLiveOrStarting: () => false, endAgentRunsInFolder: async () => true,
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res', getDataDirectory: () => '' }))
// The packages read the live MCP port at call time; it is inert here.
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, mcpSessionToken: () => 'tok', issueMcpSessionToken: () => 'tok' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => 'pw' }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, prepareLaunch: vi.fn() }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { composeProviders } = await import('../../../src/main/providers/compose')
const { _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { doorSafeParse } = await import('../../helpers/spawn-door')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'

beforeAll(() => {
  _resetProviderRegistryForTest()
  composeProviders()
})
afterAll(() => _resetProviderRegistryForTest())
beforeEach(() => { spawnPty.mockClear(); beginSpawnPreparation.mockClear() })

/** The refusal the renderer gets, and proof nothing started. */
const refused = async (options: Record<string, unknown>): Promise<string> => {
  const err = await spawn({}, SID, options).then(() => null, (e: unknown) => e)
  expect(err, 'the request was taken').toBeInstanceOf(Error)
  expect(spawnPty).not.toHaveBeenCalled()
  expect(beginSpawnPreparation).not.toHaveBeenCalled()
  return (err as Error).message
}

describe('the handler holds each harness\'s own fields to that harness\'s own schema', () => {
  it('an enabled legacy-version pin that is not semver is refused, naming the field', async () => {
    const message = await refused({ cwd: 'C:/w', legacyVersion: { enabled: true, version: 'not-semver' } })
    expect(message).toMatch(/^Invalid parameters:/)
    expect(message).toContain('legacyVersion')
  })

  it('a pin that is off may carry a stale version, as before, and the launch goes ahead', async () => {
    await spawn({}, SID, { cwd: 'C:/w', legacyVersion: { enabled: false, version: 'stale' } })
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('the agent templates keep their bounds: too many, a name too long, a prompt too long', async () => {
    const one = { name: 'a', description: 'b', prompt: 'c' }
    expect(await refused({ cwd: 'C:/w', agentsConfig: Array.from({ length: 201 }, () => one) })).toContain('agentsConfig')
    expect(await refused({ cwd: 'C:/w', agentsConfig: [{ ...one, name: 'n'.repeat(201) }] })).toContain('agentsConfig')
    expect(await refused({ cwd: 'C:/w', agentsConfig: [{ ...one, prompt: 'p'.repeat(100_001) }] })).toContain('agentsConfig')
  })

  it('the agent templates at their bounds go ahead', async () => {
    const small = { name: 'a', description: 'b', prompt: 'c' }
    await spawn({}, SID, { cwd: 'C:/w', agentsConfig: Array.from({ length: 200 }, () => small) })
    const big = { name: 'n'.repeat(200), description: 'd'.repeat(2000), prompt: 'p'.repeat(100_000), model: 'm'.repeat(64), tools: ['t'] }
    await spawn({}, SID, { cwd: 'C:/w', agentsConfig: [big] })
    expect(spawnPty).toHaveBeenCalledTimes(2)
  })

  it('a field of the wrong type is refused', async () => {
    expect(await refused({ cwd: 'C:/w', disableAutoMemory: 'yes' })).toContain('disableAutoMemory')
  })

  it('a refusal from the harness check is one "Invalid parameters" answer, with every problem in it', async () => {
    const message = await refused({ cwd: 'C:/w', disableAutoMemory: 'yes', legacyVersion: { enabled: true, version: 'x' } })
    expect(message).toMatch(/^Invalid parameters:/)
    expect(message).toContain('disableAutoMemory')
    expect(message).toContain('legacyVersion')
  })

  it('a request with none of them goes ahead and reaches pty-manager with its fields as sent', async () => {
    await spawn({}, SID, { cwd: 'C:/w', disableAutoMemory: true, agentsConfig: [{ name: 'a', description: 'b', prompt: 'c' }] })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawnPty.mock.calls[0][2]).toMatchObject({ cwd: 'C:/w', disableAutoMemory: true, agentsConfig: [{ name: 'a', description: 'b', prompt: 'c' }] })
  })
})

// The helper the other tests parse a request with (tests/helpers/spawn-door.ts)
// stands for the door's two steps. A test file that stood the registry in with
// providers of its own, or reset it, would otherwise be handed a door with no
// package behind it, which takes any harness field.
describe('the helper that stands for the door checks each harness even after the registry was reset', () => {
  const BAD = { cwd: 'C:/w', legacyVersion: { enabled: true, version: 'not-semver' } }

  it('refuses a bad harness field, and still does after a test reset the registry', () => {
    expect(doorSafeParse(BAD).success).toBe(false)
    _resetProviderRegistryForTest()
    try {
      const again = doorSafeParse(BAD)
      expect(again.success).toBe(false)
      if (!again.success) expect(again.error.message).toContain('legacyVersion')
    } finally {
      _resetProviderRegistryForTest()
      composeProviders()
    }
  })
})
