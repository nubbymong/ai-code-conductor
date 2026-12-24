import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

/**
 * 2.1.3-beta.44: every terminal on this computer is held by the session
 * helper, and no saved setting says otherwise. The two settings earlier builds
 * saved (plain terminals, and since beta.38 agent sessions) are neither read
 * nor written:
 *  - whatever the settings file holds, or when it cannot be read, one manager
 *    is made at start-up and started;
 *  - with it, a start of each provider's CLI (spawnAgentPty) and of a plain
 *    terminal (spawnPlainPty), reached as the PTY manager reaches them, is the
 *    real manager's own spawn, never node-pty's.
 */

const h = vi.hoisted(() => ({
  settings: undefined as Record<string, unknown> | null | undefined,
  /** How a settings file that is there reads: set, readConfigChecked says so (unset: ok, or absent when nothing is saved). */
  outcome: undefined as 'unparseable' | 'failed' | undefined,
  /** readConfig throws (config-manager's own never does; the wiring guards it all the same). */
  throws: false,
  made: [] as Array<{ start: ReturnType<typeof vi.fn> }>,
  current: null as unknown,
}))

const ptySpawn = vi.hoisted(() => vi.fn())
vi.mock('node-pty', () => ({ spawn: ptySpawn }))
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => 'C:\\app' } }))
vi.mock('../../../src/main/config-manager', () => ({
  // A settings file that is not there reads null, as config-manager answers.
  readConfig: () => {
    if (h.throws) throw new Error('the settings file cannot be read')
    return h.settings === undefined ? null : h.settings
  },
  // A file that is there and does not read answers null with its outcome, as config-manager does.
  readConfigChecked: () => (h.outcome ? { value: null, outcome: h.outcome } : h.settings === undefined ? { value: null, outcome: 'absent' } : { value: h.settings, outcome: 'ok' }),
  migrateConfigToProviderShape: (c: Record<string, unknown>) => c,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: () => {} }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 0, serveToolStream: () => false }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  getLocalSessionSettingsPath: (id: string) => `C:/Users/u/.claude/settings-${id}.json`,
  getLocalSessionMcpConfigPath: (id: string) => `C:/Users/u/.claude/mcp-${id}.json`,
  switchMcpConfigToHelper: () => 'switched',
}))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ switchHooksToHelper: () => 'switched' }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ helperHookEvent: () => {}, beginHelperHooks: () => {}, endHelperHooks: () => {}, helperHooksTaken: () => true }))
vi.mock('../../../src/main/session-helper/install', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/install')>()),
  helperRootDir: () => 'C:\\user\\helper',
  bundledHelperPath: () => 'C:\\app\\helper\\aicc-helper.exe',
}))
vi.mock('../../../src/main/session-state', () => ({ peekSessionState: () => null }))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const fs = await import('node:fs')
  return {
    ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
    mkdirSecure: (d: string) => { fs.mkdirSync(d, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (f: string, data: string) => { fs.writeFileSync(f, data) },
  }
})
// The wiring makes a stand-in manager (as session-helper-app-wiring.test.ts
// does); the spawn cases below take the real one with importActual.
vi.mock('../../../src/main/session-helper/manager', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-helper/manager')>()
  class SessionHelperManager {
    enabled = false
    start = vi.fn(async (o: { plain?: boolean; agents?: boolean }) => { this.enabled = (o.plain ?? true) || (o.agents ?? false) })
    setRouting = vi.fn()
    stopRouting = vi.fn()
    constructor(readonly deps: Record<string, unknown>) { h.made.push(this as never) }
    onChange() {}
    isEnabled() { return this.enabled }
  }
  return {
    ...real,
    SessionHelperManager,
    getSessionHelper: () => h.current,
    setSessionHelper: (m: unknown) => { h.current = m },
    crashMarkIn: () => false,
    agentRecordsIn: () => false,
    removeOldCopiesWithHelperOff: async () => [],
  }
})

import { initSessionHelper } from '../../../src/main/session-helper/app-wiring'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { FakeHelper } from './session-helper-fake-holder'

/** What a settings file may hold of the two settings earlier builds saved. */
const SAVED: ReadonlyArray<[string, Record<string, unknown> | undefined]> = [
  ['nothing saved', undefined],
  ['a file with no such setting', { theme: 'dark' }],
  ['plain terminals saved off', { plainTerminalsThroughHelper: false }],
  ['agent sessions saved off (beta.38 to beta.43)', { agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true }],
  ['both saved off', { plainTerminalsThroughHelper: false, agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true }],
  ['both saved on', { plainTerminalsThroughHelper: true, agentSessionsThroughHelper: true }],
]

beforeEach(() => {
  h.settings = undefined
  h.outcome = undefined
  h.throws = false
  h.made.length = 0
  h.current = null
})

describe('the helper comes up at every start, whatever is saved (the wiring)', () => {
  it.each(SAVED)('%s: one manager, started', (_what, saved) => {
    h.settings = saved
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true })
  })

  it('a settings file that is there and cannot be read, and a read that throws: the same', () => {
    for (const outcome of ['unparseable', 'failed', 'throws'] as const) {
      h.made.length = 0
      h.current = null
      h.settings = null
      h.outcome = outcome === 'throws' ? undefined : outcome
      h.throws = outcome === 'throws'
      initSessionHelper(() => {})
      expect(h.made, outcome).toHaveLength(1)
      expect(h.made[0].start, outcome).toHaveBeenCalledWith({ atStartup: true })
    }
  })
})

// The real manager, started as initSessionHelper starts it, and a start of each
// kind of terminal through the doors the PTY manager uses.
describe('a start of each terminal goes through the helper', () => {
  let dir: string
  let helper: FakeHelper
  const managers: Array<{ shutdown(): unknown }> = []

  const fakePty = (): IPty => ({ pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} }) as unknown as IPty
  const opts = () => ({ name: 'xterm-256color', cols: 120, rows: 30, cwd: 'C:\\Users\\someone\\project', env: { Path: 'C:\\Windows' }, useConpty: true })

  beforeEach(() => {
    ptySpawn.mockReset()
    ptySpawn.mockImplementation(() => fakePty())
    dir = mkdtempSync(join(tmpdir(), 'aicc-agent-default-'))
    mkdirSync(join(dir, 'install', 'helper'), { recursive: true })
    writeFileSync(join(dir, 'install', 'helper', 'aicc-helper.exe'), 'MZ the installed helper')
    helper = new FakeHelper()
  })

  afterEach(async () => {
    const real = await vi.importActual<typeof import('../../../src/main/session-helper/manager')>('../../../src/main/session-helper/manager')
    for (const m of managers.splice(0)) { try { await m.shutdown() } catch { /* the test's own */ } }
    real.setSessionHelper(null)
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 })
  })

  async function started() {
    const real = await vi.importActual<typeof import('../../../src/main/session-helper/manager')>('../../../src/main/session-helper/manager')
    const m = new real.SessionHelperManager({
      platform: 'win32',
      root: join(dir, 'user', 'helper'),
      bundled: join(dir, 'install', 'helper', 'aicc-helper.exe'),
      exec: async (file, args) => helper.exec(file, args),
      openStream: async (endpoint) => helper.openStream(endpoint),
      spawnDirect: (file, args, o) => ptySpawn(file, args, o),
      newTabId: () => 'newtab0123456789abcdef01',
      conptySource: () => null,
      log: () => {},
    })
    managers.push(m)
    real.setSessionHelper(m)
    // What initSessionHelper hands start().
    void m.start({ atStartup: true })
    const spawnAgent = vi.spyOn(m, 'spawnAgent').mockImplementation(() => fakePty())
    const spawn = vi.spyOn(m, 'spawn').mockImplementation(() => fakePty())
    return { real, m, spawnAgent, spawn }
  }

  it('each provider\'s start is the helper\'s agent spawn, a plain terminal\'s its plain spawn, never node-pty\'s own', async () => {
    const { real, spawnAgent, spawn } = await started()
    PROVIDER_IDS.forEach((kind, i) => {
      real.spawnAgentPty({ sessionId: `abcdef0123456789abcdef0${i}`, kind }, 'C:\\tools\\cli.exe', [], opts())
    })
    real.spawnPlainPty({ sessionId: 'abcdef0123456789abcdef10', plain: true }, 'C:\\Windows\\cmd.exe', [], opts())
    expect(spawnAgent.mock.calls.map(([ctx]) => ctx.kind)).toEqual([...PROVIDER_IDS])
    expect(PROVIDER_IDS.length).toBeGreaterThanOrEqual(2)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a terminal that is not a plain one (an SSH session, a sign-in tab) is node-pty\'s own, as before', async () => {
    const { real, spawn } = await started()
    real.spawnPlainPty({ sessionId: 'abcdef0123456789abcdef11', plain: false }, 'C:\\Windows\\cmd.exe', [], opts())
    expect(spawn).not.toHaveBeenCalled()
    expect(ptySpawn).toHaveBeenCalledTimes(1)
  })
})
