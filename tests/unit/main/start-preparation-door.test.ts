// What the PTY manager does with a package's answer before its start (SessionProvider.localLaunch.prepare): it takes
// "ready", or a hold with something to wait on, and for a session that names an account, that account. Any other answer
// starts nothing and the tab says why; a hold's promise sets only what a hold may set; and an answer that carries a
// shell opens no terminal.
//
// The made-up assistant Kite (tests/fixtures/third-harness) with a preparation of the case's own, registered as its
// package and started through the REAL spawnPty. The one thing changed for Kite is the app's list of ids. node-pty
// records, nothing is started.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { KITE_ID, kitePackage } from '../../fixtures/third-harness/main'

const h = vi.hoisted(() => ({
  /** The app's id list as the mock hands it out: one array, added to in place. */
  ids: [] as string[],
  root: '',
  spawns: [] as string[],
  /** What the tab was told. */
  told: [] as Array<[string, unknown]>,
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS, 'kite')
  return { ...real, PROVIDER_IDS: h.ids, isProviderId: (v: unknown) => v === 'kite' || real.isProviderId(v) }
})
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on() {} },
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd(), getVersion: () => '0.0.0-test', on: () => {}, quit: () => {} },
  ipcMain: { handle: () => {}, on: () => {} },
  protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
  safeStorage: { isEncryptionAvailable: () => false },
}))
vi.mock('node-pty', () => ({
  spawn: (file: string) => {
    h.spawns.push(file)
    return { pid: 4545, cols: 80, rows: 24, process: file, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {}, pause() {}, resume() {}, clear() {} }
  },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => path.join(h.root, 'resources'), getDataDirectory: () => path.join(h.root, 'resources'), registerSetupHandlers: () => {} }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getLogSupervisor: () => null, getTranscriptBinder: () => null }))
vi.mock('../../../src/main/conductor-mcp-server', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/conductor-mcp-server')>()), getConductorMcpPort: () => 0 }))
vi.mock('../../../src/main/hooks', () => ({ getGateway: () => null, isExactBindSourceActive: () => true }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  writeLocalSessionSettings: () => null, removeLocalSessionSettings: () => {},
  writeLocalSessionMcpConfig: () => null, removeLocalSessionMcpConfig: () => {}, removeLocalSessionStatusUrl: () => {},
}))
vi.mock('../../../src/main/claude-account-identity', () => ({
  captureClaudeAccount: () => {}, clearClaudeAccount: () => {}, getAccountIdentity: () => null, pushAccountIdentity: () => {}, startWatchingAccountIdentity: () => {}, stopWatchingAccountIdentity: () => {}, getWatchedProfileId: () => null, getClaudeProfileId: () => undefined,
}))
vi.mock('../../../src/main/session-registry', () => ({ updateSessionMeta: () => {}, clearSessionMeta: () => {}, markPtySessionAlive: () => {}, markPtySessionGone: () => {}, isPtySessionLive: () => false }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/vision-manager', () => ({ isGlobalVisionRunning: () => false, getGlobalVisionConfig: () => null, teardownVisionSession: () => {} }))
vi.mock('../../../src/main/config-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/config-manager')>()),
  readConfig: () => ({}),
  readConfigChecked: () => ({ value: {}, outcome: 'ok' }),
  getConfigDir: () => path.join(h.root, 'resources'),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ localLaunchRefusal: () => null, launchRefusal: () => null }) }))

const { spawnPty, killPty } = await import('../../../src/main/pty-manager')
const { registerProviderPackage, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { profileConsumerCount } = await import('../../../src/main/profile-consumers')
const { pendingStart, isLiveOrStarting } = await import('../../../src/main/sessions/session-directory')

const SID = 'door000000000000000000000001'
/** The account a case's session names, and one it does not. */
const NAMED = 'profile-kite-named-000001'
const OTHER = 'profile-kite-other-000002'
const KITE_BIN = '/opt/kite/bin/kite'
const UNKNOWN = /gave an answer about its start that this app does not know/
const ANOTHER_ACCOUNT = /answered its start for another account/
const NOTHING_NEW = /held its start again with nothing new/

const win = { webContents: { send: (channel: string, ...args: unknown[]) => { h.told.push([channel, args[0]]) } }, isDestroyed: () => false } as never

const ready = (account: string | undefined, more: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ kind: 'ready', account, designatedWorktree: null, prepared: {}, ...more })
const never = new Promise<never>(() => {})
const hold = (account: string, until: unknown): Record<string, unknown> => ({ kind: 'hold', account, why: 'held by the case', until })

/** Kite, with the case's preparation: what each pass was asked with, and the starts made. */
const asked: Array<Record<string, unknown>> = []
const started: string[] = []
function register(prepare: (options: Record<string, unknown>, pass: number) => unknown): void {
  _resetProviderRegistryForTest()
  const localLaunch = {
    prepare: (request: { options?: Record<string, unknown> }) => {
      asked.push({ ...request.options })
      return prepare(request.options ?? {}, asked.length)
    },
    start: (request: { sessionId: string; resolvedCwd: string }, core: { spawnAgentPty: (...a: unknown[]) => unknown }) => {
      started.push(request.resolvedCwd)
      return { ptyProcess: core.spawnAgentPty({ sessionId: request.sessionId, kind: KITE_ID }, KITE_BIN, [], { cwd: request.resolvedCwd, env: {} }), launchedAt: 1 }
    },
  }
  registerProviderPackage({ ...kitePackage, session: { ...kitePackage.session, localLaunch } as never })
}

let project = ''
const start = (more: Record<string, unknown> = {}): void => spawnPty(win, SID, { provider: KITE_ID, cwd: project, profileId: NAMED, ...more } as never)
const turn = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) }
const nothingStarted = (): void => {
  expect(h.spawns).toEqual([])
  expect(started).toEqual([])
}
const nothingHeld = (): void => {
  expect([profileConsumerCount(NAMED), profileConsumerCount(OTHER)]).toEqual([0, 0])
  expect(pendingStart(SID)).toBeUndefined()
  expect(isLiveOrStarting(SID)).toBe(false)
}

beforeEach(() => {
  try { killPty(SID) } catch { /* not started */ }
  h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'start-door-')))
  project = path.join(h.root, 'project')
  fs.mkdirSync(project, { recursive: true })
  fs.mkdirSync(path.join(h.root, 'resources'), { recursive: true })
  h.spawns.length = 0
  h.told.length = 0
  asked.length = 0
  started.length = 0
})
afterAll(() => {
  try { killPty(SID) } catch { /* not started */ }
  _resetProviderRegistryForTest()
})

/** What a package may not say, and what the tab is told of it. */
const REFUSED: Array<[string, () => unknown, RegExp]> = [
  ['a promise of "ready", from an async preparation', async () => ready(NAMED), UNKNOWN],
  ['a promise of a hold, from an async preparation', async () => hold(NAMED, never), UNKNOWN],
  ['an async preparation that refuses', async () => { throw new Error('refused too late') }, UNKNOWN],
  ['an empty answer', () => ({}), UNKNOWN],
  ['a kind that is neither: "refused"', () => ({ ...ready(NAMED), kind: 'refused' }), UNKNOWN],
  ['a kind in another case: "Hold"', () => ({ ...hold(NAMED, never), kind: 'Hold' }), UNKNOWN],
  ['no answer at all', () => undefined, UNKNOWN],
  ['a hold with nothing to wait on', () => hold(NAMED, undefined), UNKNOWN],
  ['a hold whose wait is no promise', () => hold(NAMED, { settled: true }), UNKNOWN],
  ['a hold whose words are no text', () => ({ ...hold(NAMED, never), why: Symbol('held') }), UNKNOWN],
  ['ready on another account than the session names', () => ready(OTHER), ANOTHER_ACCOUNT],
  ['ready on no account, for a session that names one', () => ready(undefined), ANOTHER_ACCOUNT],
  ['a hold of another account than the session names', () => hold(OTHER, Promise.reject(new Error('the wait failed'))), ANOTHER_ACCOUNT],
]

describe('a package\'s answer before its start that the app does not know starts nothing', () => {
  // Mutation to prove this can fail: preparationAnswer hands the answer on unchecked (or checks the kind, the wait or
  // the account alone).
  it.each(REFUSED)('%s', async (_name, answer, words) => {
    register(answer)
    expect(() => start()).toThrow(words)
    await turn()
    nothingStarted()
    nothingHeld()
  })

  // The same at the pass after a hold, where the account is held: it is given back, and the tab is told why.
  it.each(REFUSED)('after a hold: %s', async (_name, answer, words) => {
    register((_options, pass) => (pass === 1 ? hold(NAMED, Promise.resolve({ refreshAwaited: true })) : answer()))
    start()
    expect(profileConsumerCount(NAMED), 'held while it waits').toBe(1)
    await turn()
    nothingStarted()
    nothingHeld()
    expect(h.told.map(([channel]) => channel)).toEqual([`pty:data:${SID}`, `pty:exit:${SID}`])
    expect(String(h.told[0][1])).toMatch(words)
  })

  // For a session that names no account, the account a hold is for is the hold's own: without one there is none to hold.
  it.each([['no account', undefined], ['an empty account', ''], ['a number', 7]])('a hold of %s, for a session that names none', async (_name, account) => {
    register(() => ({ ...hold(NAMED, never), account }))
    expect(() => start({ profileId: undefined })).toThrow(UNKNOWN)
    await turn()
    nothingStarted()
    nothingHeld()
  })

  // Mutation to prove this can fail: the manager calls the wait's own `then` (pending.then, without Promise.resolve).
  it('a hold whose wait throws when it is waited on: nothing stays held, the tab is told why, and the next start works', async () => {
    register((_options, pass) => (pass === 1 ? hold(NAMED, { then: () => { throw new Error('the wait broke') } }) : ready(NAMED)))
    start()
    await turn()
    nothingStarted()
    nothingHeld()
    expect(h.told.map(([channel]) => channel)).toEqual([`pty:data:${SID}`, `pty:exit:${SID}`])
    expect(String(h.told[0][1])).toContain('the wait broke')
    start()
    expect(h.spawns).toEqual([KITE_BIN])
  })

  // Mutation to prove this can fail: the check in heldOptions that a hold brings something new. Without it the package
  // is asked without end: the case's own stop at 20 passes then ends the start with other words.
  it('a hold that brings nothing new ends the start: nothing stays held, the tab is told why, and the next start works', async () => {
    let good = false
    register((_options, pass) => {
      if (good) return ready(NAMED)
      if (pass > 20) throw new Error('asked without end')
      return hold(NAMED, Promise.resolve({ refreshAwaited: true }))
    })
    start()
    await turn()
    expect(asked).toHaveLength(2)
    nothingStarted()
    nothingHeld()
    expect(h.told.map(([channel]) => channel)).toEqual([`pty:data:${SID}`, `pty:exit:${SID}`])
    expect(String(h.told[0][1])).toMatch(NOTHING_NEW)
    good = true
    start()
    expect(h.spawns).toEqual([KITE_BIN])
  })

  // Mutation to prove this can fail: the manager takes a package's answer with a shell for a terminal tab's.
  it('an answer that carries a shell opens no terminal', async () => {
    register(() => ready(NAMED, { shell: { cmd: '/bin/made-up-shell', args: [], env: {} } }))
    expect(() => start()).toThrow(/is not one this app can start/)
    await turn()
    nothingStarted()
    nothingHeld()
  })
})

describe('a package\'s answer the app knows starts its own program', () => {
  it('ready, on the account the session names', () => {
    register(() => ready(NAMED))
    start()
    expect(h.spawns).toEqual([KITE_BIN])
  })

  // A session that names no account takes the one its package answers for.
  it('ready, for a session that names none', () => {
    register(() => ready(OTHER))
    start({ profileId: undefined })
    expect(h.spawns).toEqual([KITE_BIN])
  })

  // Mutation to prove this can fail: the manager calls the wait's own `then` (pending.then, without Promise.resolve).
  it('a hold whose wait answers twice starts one program', async () => {
    const twice = { then: (settled: (v: unknown) => void) => { settled({ refreshAwaited: true }); settled({ refreshAwaited: true }) } }
    register((_options, pass) => (pass === 1 ? hold(NAMED, twice) : ready(NAMED)))
    start()
    await turn()
    expect(asked).toHaveLength(2)
    expect(h.spawns).toEqual([KITE_BIN])
  })

  it('three holds, each with something new, and then ready', async () => {
    const brings = [{ refreshAwaited: true }, { projectGate: { status: 'clean' } }, { projectGateDirs: ['a folder'] }]
    register((_options, pass) => (pass <= 3 ? hold(NAMED, Promise.resolve(brings[pass - 1])) : ready(NAMED)))
    start()
    await turn()
    expect(asked).toHaveLength(4)
    expect(h.spawns).toEqual([KITE_BIN])
  })

  // Mutation to prove this can fail: the held pass is asked with everything the hold settled with over its own options.
  it('a hold that settles with more than a hold may set: the rest is left out, and the start is the session\'s own', async () => {
    const verdict = { status: 'clean' }
    const more = { profileId: OTHER, shellOnly: true, cwd: h.root, provider: 'claude', configLabel: 'not its own', resume: { uuid: 'x', cwd: h.root } }
    register((_options, pass) => (pass === 1
      ? hold(NAMED, Promise.resolve({ refreshAwaited: true, projectGate: verdict, projectGateDirs: [project], ...more }))
      : ready(NAMED)))
    start({ configLabel: 'its own' })
    await turn()
    expect(asked[1]).toEqual({ provider: KITE_ID, cwd: project, profileId: NAMED, configLabel: 'its own', refreshAwaited: true, projectGate: verdict, projectGateDirs: [project] })
    expect(h.spawns).toEqual([KITE_BIN])
    expect(started).toEqual([project])
    expect(profileConsumerCount(NAMED)).toBe(0)
    expect(pendingStart(SID)).toBeUndefined()
  })
})
