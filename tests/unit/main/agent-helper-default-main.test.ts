import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

/**
 * 2.1.3-beta.38 (RECP3 PR 3; crash recovery phase 7, moved into beta.38 by
 * the owner's 13 Dec decision): main's side of the local default. Agent
 * sessions on this computer go through the session helper by default, on
 * every system the helper runs on:
 *  - nothing saved (a new install, or a settings file that predates the
 *    setting): main reads the route on, the helper comes up carrying agent
 *    sessions, and a Claude Code start and a start of the other provider each
 *    go through the helper's agent spawn (a spy on the real manager's
 *    spawnAgent, reached through spawnAgentPty as the PTY manager reaches it);
 *  - a saved false without the one-time move's guard (the old baked default,
 *    or an off under the preview) reads on too, from the first start after the
 *    update, before the window's hydrate saves the move;
 *  - a saved false with the guard (an off chosen after the move) reads off,
 *    and a start then goes the usual way (node-pty's own spawn);
 *  - main and the window agree on every saved shape: main's read equals what
 *    the window's hydrate leaves (the renderer's own migration, run here).
 * The plain terminals' setting keeps its own default (off), whatever this one
 * says.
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

import { AGENT_DEFAULT_ON_GUARD, AGENT_SESSIONS_SETTING, agentSessionsThroughHelperIn, applySessionHelperSettings, initSessionHelper, plainTerminalsThroughHelperIn } from '../../../src/main/session-helper/app-wiring'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { FakeHelper } from './session-helper-fake-holder'

/** The agent sessions' setting saved off past the one-time move: the only off main reads. */
const AGENTS_OFF = { [AGENT_SESSIONS_SETTING]: false, [AGENT_DEFAULT_ON_GUARD]: true }

beforeEach(() => {
  h.settings = undefined
  h.outcome = undefined
  h.throws = false
  h.made.length = 0
  h.current = null
})

describe('main reads the local default (the wiring)', () => {
  it('nothing saved: the helper comes up at start-up carrying agent sessions, and plain terminals keep their own default (off)', () => {
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  it('a settings file with no such setting (one that predates it): on', () => {
    h.settings = { theme: 'dark' }
    initSessionHelper(() => {})
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  // A default taken (owner away): a settings file that is there and cannot be
  // read answers null for any failed read, and reads agents on for that start,
  // as the window reads it (it hydrates the defaults). Before 2.1.3-beta.38 it
  // read off. It lasts one start: the next readable file decides.
  it('a settings file that is there and cannot be read (it does not parse, or the read fails) reads agents on, as the window\'s defaults do', () => {
    for (const outcome of ['unparseable', 'failed'] as const) {
      h.made.length = 0
      h.current = null
      h.settings = null
      h.outcome = outcome
      initSessionHelper(() => {})
      expect(h.made, outcome).toHaveLength(1)
      expect(h.made[0].start, outcome).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
    }
  })

  it('a read that throws reads agents on as well, and plain terminals off', () => {
    h.throws = true
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  it('a saved false without the guard (the old baked default) reads on from the first start after the update, before the window saves the move', () => {
    h.settings = { [AGENT_SESSIONS_SETTING]: false }
    initSessionHelper(() => {})
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  it('a saved false with the guard (an off chosen after the move) stays off: nothing is made', () => {
    h.settings = { ...AGENTS_OFF }
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(0)
    // The next settings save with the same off: still nothing.
    applySessionHelperSettings()
    expect(h.made).toHaveLength(0)
  })

  it('a user\'s off survives the next update: the saved pair reads off at every later start', () => {
    h.settings = { ...AGENTS_OFF, theme: 'dark', lastSeenVersion: 'next' }
    for (let start = 0; start < 3; start++) initSessionHelper(() => {})
    expect(h.made).toHaveLength(0)
    expect(agentSessionsThroughHelperIn(h.settings)).toBe(false)
  })
})

describe('main and the window read the same route for every saved shape', () => {
  it('main\'s read equals what the window\'s hydrate leaves, and the guard is the window\'s own field', async () => {
    vi.doMock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(async () => true) }))
    const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
    const shapes: Array<Record<string, unknown>> = [
      {},
      { [AGENT_SESSIONS_SETTING]: true },
      { [AGENT_SESSIONS_SETTING]: false },
      { [AGENT_SESSIONS_SETTING]: true, [AGENT_DEFAULT_ON_GUARD]: true },
      { ...AGENTS_OFF },
    ]
    for (const saved of shapes) {
      useSettingsStore.getState().hydrate(saved as never)
      const hydrated = useSettingsStore.getState().settings as unknown as Record<string, unknown>
      expect(hydrated[AGENT_SESSIONS_SETTING] !== false, JSON.stringify(saved)).toBe(agentSessionsThroughHelperIn(saved))
      // The window saved the guard under the name main reads.
      expect(hydrated[AGENT_DEFAULT_ON_GUARD], JSON.stringify(saved)).toBe(true)
      // And main reads what the window saved the same way.
      expect(agentSessionsThroughHelperIn(hydrated), JSON.stringify(saved)).toBe(agentSessionsThroughHelperIn(saved))
    }
  })
})

// The real manager, started as initSessionHelper starts it from what main
// read, and a start of each provider's CLI through spawnAgentPty (the PTY
// manager's spawn for a local agent session).
describe('a start of each provider goes through the helper with nothing saved', () => {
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

  async function startedFrom(saved: Record<string, unknown> | undefined) {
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
    // What initSessionHelper hands start(), from the settings main read.
    void m.start({ atStartup: true, plain: plainTerminalsThroughHelperIn(saved), agents: agentSessionsThroughHelperIn(saved) })
    const spawnAgent = vi.spyOn(m, 'spawnAgent').mockImplementation(() => fakePty())
    return { real, m, spawnAgent }
  }

  it('nothing saved: each provider\'s start is the helper\'s agent spawn, never node-pty\'s own', async () => {
    const { real, spawnAgent } = await startedFrom(undefined)
    PROVIDER_IDS.forEach((kind, i) => {
      real.spawnAgentPty({ sessionId: `abcdef0123456789abcdef0${i}`, kind }, 'C:\\tools\\cli.exe', [], opts())
    })
    expect(spawnAgent.mock.calls.map(([ctx]) => ctx.kind)).toEqual([...PROVIDER_IDS])
    expect(PROVIDER_IDS.length).toBeGreaterThanOrEqual(2)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('a saved false without the guard: the same', async () => {
    const { real, spawnAgent } = await startedFrom({ [AGENT_SESSIONS_SETTING]: false })
    PROVIDER_IDS.forEach((kind, i) => real.spawnAgentPty({ sessionId: `abcdef0123456789abcdef1${i}`, kind }, 'C:\\tools\\cli.exe', [], opts()))
    expect(spawnAgent).toHaveBeenCalledTimes(PROVIDER_IDS.length)
    expect(ptySpawn).not.toHaveBeenCalled()
  })

  it('an off saved past the move: each start goes the usual way (node-pty\'s own spawn), not through the helper', async () => {
    const { real, spawnAgent } = await startedFrom({ ...AGENTS_OFF })
    PROVIDER_IDS.forEach((kind, i) => real.spawnAgentPty({ sessionId: `abcdef0123456789abcdef2${i}`, kind }, 'C:\\tools\\cli.exe', [], opts()))
    expect(spawnAgent).not.toHaveBeenCalled()
    expect(ptySpawn).toHaveBeenCalledTimes(PROVIDER_IDS.length)
  })
})
