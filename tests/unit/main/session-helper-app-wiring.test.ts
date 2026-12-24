import { describe, it, expect, vi, beforeEach } from 'vitest'

// The session helper's place in the app (2.1.3-beta.6, plan section B): made
// from the saved setting, plugged into the Machines page, switched by a
// settings save, ended at a normal quit. The manager is a fake here, so
// nothing is copied or started.

const h = vi.hoisted(() => ({
  settings: {} as Record<string, unknown> | null,
  made: [] as Array<{ deps: Record<string, unknown>; start: ReturnType<typeof vi.fn>; setRouting: ReturnType<typeof vi.fn>; stopRouting: ReturnType<typeof vi.fn>; shutdown: ReturnType<typeof vi.fn>; noteSavedTabs: ReturnType<typeof vi.fn>; noteWindowStall: ReturnType<typeof vi.fn>; releaseForUpdate: ReturnType<typeof vi.fn>; reclaim: ReturnType<typeof vi.fn>; tabsKeptThroughUpdate: ReturnType<typeof vi.fn>; enabled: boolean }>,
  /** The saved session file as peekSessionState reads it; an Error: it does not read. */
  savedState: null as { sessions: unknown[] } | null | Error,
  savedStateReads: 0,
  /** What the manager's endsForUpdate answers. */
  updateEnds: Promise.resolve() as Promise<void>,
  machinesSource: vi.fn(),
  current: null as unknown,
  quitAnswer: null as Promise<void> | null,
  /** The last run with the helper on did not quit normally (its running mark is there). */
  crashMark: false,
  crashMarkAsked: [] as string[],
  /** The store holds an agent session's record a quit left (a held CLI it could not wait to end). */
  agentRecords: false,
  agentRecordsAsked: [] as string[],
  /** 2.1.3-beta.8 (A4): what the hooks wiring calls. */
  switchHooks: vi.fn((_a: unknown) => 'switched'),
  helperEvent: vi.fn(),
  helperEnded: vi.fn(),
  helperTaking: vi.fn(() => true),
  /** 2.1.3-beta.40 (OPT40 PR 8): the Claude Code version the app has read so far (peekClaudeCliVersion): null while it has none. */
  cliVersion: null as string | null,
  peekCli: vi.fn(() => h.cliVersion),
  /** 2.1.3-beta.11 (B2): what the tools wiring calls. */
  mcpPort: 19333,
  serveStream: vi.fn((_id: string, _link: unknown) => true),
  switchMcp: vi.fn((_a: unknown) => 'switched'),
  providers: {} as Record<string, unknown>,
  /** 2.1.3-beta.15 (B1): what readConfigChecked says of a settings file that gives nothing (settings null). */
  settingsOutcome: 'failed' as 'absent' | 'unparseable' | 'failed',
  /** Each start-up clean-up of old copies begun, with what it was given. */
  cleanUps: [] as Array<{ root: string; bundled: string; stop: () => boolean }>,
  /** Set: a clean-up ends only once this settles (a slow listing). */
  cleanUpGate: null as Promise<void> | null,
}))

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => 'C:\\app' } }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: () => { if (h.settings === null) throw new Error('unreadable'); return h.settings },
  readConfigChecked: () => (h.settings === null ? { value: null, outcome: h.settingsOutcome } : { value: h.settings, outcome: 'ok' }),
  // 2.1.3-beta.38: the saved file's own reader of each tab entry, marked so a
  // case sees the records' entries went through it.
  migrateConfigToProviderShape: (c: Record<string, unknown>) => ({ provider: 'claude', ...c, readBy: 'migrateConfigToProviderShape' }),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: h.machinesSource }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({
  getLocalSessionSettingsPath: (id: string) => `C:/Users/u/.claude/settings-${id}.json`,
  getLocalSessionMcpConfigPath: (id: string) => `C:/Users/u/.claude/mcp-${id}.json`,
  switchMcpConfigToHelper: h.switchMcp,
}))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => h.mcpPort, serveToolStream: h.serveStream }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: (id: string) => h.providers[id] }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ switchHooksToHelper: h.switchHooks }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ helperHookEvent: h.helperEvent, endHelperHooks: h.helperEnded, helperHooksTaken: h.helperTaking }))
vi.mock('../../../src/main/session-helper/install', () => ({ helperRootDir: () => 'C:\\user\\helper', bundledHelperPath: () => 'C:\\app\\helper\\aicc-helper.exe' }))
vi.mock('../../../src/main/session-state', () => ({
  peekSessionState: () => {
    h.savedStateReads++
    if (h.savedState instanceof Error) throw h.savedState
    return h.savedState
  },
}))
vi.mock('../../../src/main/session-helper/manager', () => {
  class SessionHelperManager {
    enabled = false
    start = vi.fn(async (o: { plain?: boolean; agents?: boolean }) => { this.enabled = (o.plain ?? true) || (o.agents ?? false) })
    setRouting = vi.fn((r: { plain: boolean; agents: boolean }) => { this.enabled = r.plain || r.agents })
    stopRouting = vi.fn(() => { this.enabled = false })
    shutdown = vi.fn((): Promise<void> | null => h.quitAnswer)
    noteSavedTabs = vi.fn()
    noteWindowStall = vi.fn()
    releaseForUpdate = vi.fn((tabs: ReadonlySet<string> | null) => tabs?.size ?? 0)
    endsForUpdate = vi.fn(() => h.updateEnds)
    reclaim = vi.fn(() => 0)
    /** The stand-in keeps each tab whose id ends in 1. */
    tabsKeptThroughUpdate = vi.fn((tabs: ReadonlySet<string>) => new Set([...tabs].filter((t) => t.endsWith('1'))))
    serviceState = () => ({ state: this.enabled ? 'ready' : 'off', held: 0, lastError: null })
    constructor(readonly deps: Record<string, unknown>) { h.made.push(this as never) }
    onChange() {}
    isEnabled() { return this.enabled }
  }
  return {
    SessionHelperManager,
    getSessionHelper: () => h.current,
    crashMarkIn: (root: string) => { h.crashMarkAsked.push(root); return h.crashMark },
    agentRecordsIn: (root: string) => { h.agentRecordsAsked.push(root); return h.agentRecords },
    setSessionHelper: (m: unknown) => { h.current = m },
    removeOldCopiesWithHelperOff: async (opts: { root: string; bundled: string; stop: () => boolean }) => {
      h.cleanUps.push(opts)
      if (h.cleanUpGate) await h.cleanUpGate
      return []
    },
  }
})

import {
  QUIT_WAIT_MS, agentSessionsThroughHelperIn, applySessionHelperSettings, holdQuitForSessionHelper, initSessionHelper, loadOrHelperRecords, noteSessionHelperTabs, setClaudeVersionSource, noteSessionHelperWindow, plainTerminalsThroughHelperIn, savedStateFromHelperRecords,
  UPDATE_END_WAIT_MS, keptThroughThisUpdate, reclaimReleasedTerminals, releaseHeldTerminalsForUpdate, sessionHelperServiceState, sessionsKeptThroughUpdate, shutdownSessionHelper,
} from '../../../src/main/session-helper/app-wiring'

/** 2.1.3-beta.38: the agent sessions' setting saved off past the one-time
 *  move to the new default (app-wiring.ts AGENT_DEFAULT_ON_GUARD): the only
 *  off main reads. A case that relied on the route being off with nothing
 *  saved sets it off with this, by name. */
const AGENTS_OFF = { agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true }

beforeEach(() => {
  h.settings = { ...AGENTS_OFF }
  h.quitAnswer = null
  h.crashMark = false
  h.crashMarkAsked.length = 0
  h.agentRecords = false
  h.agentRecordsAsked.length = 0
  h.made.length = 0
  h.current = null
  h.machinesSource.mockReset()
  h.savedState = null
  h.savedStateReads = 0
  h.updateEnds = Promise.resolve()
  h.settingsOutcome = 'failed'
  h.cleanUps.length = 0
  h.cleanUpGate = null
  h.cliVersion = null
  h.peekCli.mockClear()
  setClaudeVersionSource(h.peekCli)
})

describe('session helper wiring', () => {
  it('the plain terminals\' setting is on only when saved as true; the agent sessions\' (2.1.3-beta.38) is on unless an off is saved past the one-time move', () => {
    expect(plainTerminalsThroughHelperIn({ plainTerminalsThroughHelper: true })).toBe(true)
    for (const v of [undefined, null, {}, { plainTerminalsThroughHelper: 'true' }, { plainTerminalsThroughHelper: 1 }]) expect(plainTerminalsThroughHelperIn(v)).toBe(false)
    // The agent sessions' setting, each on its own: nothing saved, a saved
    // true, a value that is not a boolean, and a saved false the one-time
    // move has not passed (the old baked default) all read on.
    for (const v of [undefined, null, {}, { agentSessionsThroughHelper: true }, { agentSessionsThroughHelper: 'false' }, { agentSessionsThroughHelper: 0 }, { agentSessionsThroughHelper: false }, { agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: 'true' }, { plainTerminalsThroughHelper: true }]) expect(agentSessionsThroughHelperIn(v)).toBe(true)
    // Off only for a saved false past the move.
    expect(agentSessionsThroughHelperIn(AGENTS_OFF)).toBe(false)
    expect(agentSessionsThroughHelperIn({ ...AGENTS_OFF, plainTerminalsThroughHelper: true })).toBe(false)
    expect(plainTerminalsThroughHelperIn({ agentSessionsThroughHelper: true })).toBe(false)
  })

  it('both off at start-up, with no crash mark: nothing is made, the Machines page keeps its off source', () => {
    initSessionHelper(() => {})
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(0)
    // The mark was looked for, in the helper's own folder, and so was an
    // agent session a quit left held.
    expect(h.crashMarkAsked).toEqual(['C:\\user\\helper', 'C:\\user\\helper'])
    expect(h.agentRecordsAsked).toEqual(['C:\\user\\helper', 'C:\\user\\helper'])
    expect(h.machinesSource).not.toHaveBeenCalled()
    expect(sessionHelperServiceState()).toBeNull()
    // And the quit and the tab note have nothing to do.
    shutdownSessionHelper()
    noteSessionHelperTabs({ sessions: [{ id: 'a' }] })
  })

  it('on at start-up: one manager, plugged into the Machines page, started as a start-up (crash re-attach)', () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].deps).toMatchObject({ root: 'C:\\user\\helper', bundled: 'C:\\app\\helper\\aicc-helper.exe' })
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: true, agents: false })
    expect(h.machinesSource).toHaveBeenCalledWith(h.made[0])
  })

  it('the agent sessions\' setting alone at start-up: the helper comes up carrying agent sessions only', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  it('both settings off with the crash mark there: the helper still comes up, carrying nothing new, to end what the crash left held', () => {
    h.crashMark = true
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: false })
    expect(h.machinesSource).toHaveBeenCalledWith(h.made[0])
    // Not on: a settings save that turns one on starts it as a switch-on.
    h.settings = { agentSessionsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenLastCalledWith({ atStartup: false, plain: false, agents: true })
  })

  it('both settings off with no crash mark, but an agent session a quit left held: the helper still comes up, carrying nothing new, to end it before its tab starts again (PR review)', () => {
    h.agentRecords = true
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: false })
    expect(h.machinesSource).toHaveBeenCalledWith(h.made[0])
  })

  it('a settings save switches it: on starts it (not as a start-up), off stops routing; terminals already through it keep running', () => {
    applySessionHelperSettings()
    expect(h.made).toHaveLength(0)
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: false, plain: true, agents: false })
    // Saved again while on: not started twice.
    applySessionHelperSettings()
    expect(h.made[0].start).toHaveBeenCalledTimes(1)
    // The agent sessions' setting turned on as well: the routing changes, no second start.
    h.settings = { plainTerminalsThroughHelper: true, agentSessionsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made[0].start).toHaveBeenCalledTimes(1)
    expect(h.made[0].setRouting).toHaveBeenLastCalledWith({ plain: true, agents: true })
    // The plain one off, the agent one still on: still on, carrying agent sessions only.
    h.settings = { agentSessionsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made[0].setRouting).toHaveBeenLastCalledWith({ plain: false, agents: true })
    expect(h.made[0].stopRouting).not.toHaveBeenCalled()
    h.settings = { ...AGENTS_OFF }
    applySessionHelperSettings()
    expect(h.made[0].stopRouting).toHaveBeenCalledTimes(1)
    expect(h.made[0].shutdown).not.toHaveBeenCalled()
    // On again: the same manager, started again.
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledTimes(2)
    expect(h.made[0].start).toHaveBeenLastCalledWith({ atStartup: false, plain: true, agents: false })
  })

  it('the saved tabs reach the manager, and a normal quit shuts it down', () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    noteSessionHelperTabs({ sessions: [{ id: 'a', label: 'A', customName: 'Mine' }] })
    expect(h.made[0].noteSavedTabs).toHaveBeenCalledWith([{ id: 'a', label: 'A', customName: 'Mine' }])
    noteSessionHelperTabs(null)
    expect(h.made[0].noteSavedTabs).toHaveBeenLastCalledWith([])
    shutdownSessionHelper()
    expect(h.made[0].shutdown).toHaveBeenCalledTimes(1)
  })

  // 2.1.3-beta.38 (RECP3 PR 3, freeze detection): the window's spans (the
  // beta.34 watch, window-watch.ts) reach the manager, which writes them in
  // the running mark for the tray.
  it('a span the window did not answer reaches the manager as a stall, its end as the stall\'s end; with no helper, nothing', () => {
    expect(() => noteSessionHelperWindow(1_765_600_000_000)).not.toThrow()
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    noteSessionHelperWindow(1_765_600_000_000)
    expect(h.made[0].noteWindowStall).toHaveBeenLastCalledWith(true)
    noteSessionHelperWindow(null)
    expect(h.made[0].noteWindowStall).toHaveBeenLastCalledWith(false)
    expect(h.made[0].noteWindowStall).toHaveBeenCalledTimes(2)
  })
})

// 2.1.3-beta.15 (plan section B1): a start with both
// switches off and nothing to end removes the old helper copies an earlier
// run left. The clean-up itself (manager.ts removeOldCopiesWithHelperOff) is
// a fake here; it is checked in session-helper-old-copies.test.ts.
describe('the start-up clean-up of old helper copies (B1)', () => {
  it('both off with nothing to end: one clean-up, in the helper\'s folder, with the installed helper, and no manager', () => {
    initSessionHelper(() => {})
    expect(h.cleanUps).toHaveLength(1)
    expect(h.cleanUps[0]).toMatchObject({ root: 'C:\\user\\helper', bundled: 'C:\\app\\helper\\aicc-helper.exe' })
    expect(h.cleanUps[0].stop()).toBe(false)
    expect(h.made).toHaveLength(0)
  })

  it('2.1.3-beta.38: a settings file that is not there (a new install) reads the agent sessions\' default, on: the helper comes up carrying them, and no clean-up begins', () => {
    h.settings = null
    h.settingsOutcome = 'absent'
    initSessionHelper(() => {})
    expect(h.cleanUps).toHaveLength(0)
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start).toHaveBeenCalledWith({ atStartup: true, plain: false, agents: true })
  })

  it('a settings file that is there and cannot be read, or does not parse, begins no clean-up, and reads the defaults (2.1.3-beta.38: the agent sessions\' on), as the window does', () => {
    for (const outcome of ['failed', 'unparseable'] as const) {
      h.settings = null
      h.settingsOutcome = outcome
      initSessionHelper(() => {})
    }
    expect(h.cleanUps).toHaveLength(0)
    expect(h.made).toHaveLength(1)
    // One manager, started at each of the two starts.
    expect(h.made[0].start.mock.calls).toEqual([[{ atStartup: true, plain: false, agents: true }], [{ atStartup: true, plain: false, agents: true }]])
  })

  it('a switch on, a crash mark or an agent record at start-up: no clean-up, and the manager comes up as before', () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    h.settings = { ...AGENTS_OFF }
    h.crashMark = true
    initSessionHelper(() => {})
    h.crashMark = false
    h.agentRecords = true
    initSessionHelper(() => {})
    expect(h.cleanUps).toHaveLength(0)
    expect(h.made).toHaveLength(1)
    expect(h.made[0].start.mock.calls).toEqual([
      [{ atStartup: true, plain: true, agents: false }],
      [{ atStartup: true, plain: false, agents: false }],
      [{ atStartup: true, plain: false, agents: false }],
    ])
  })

  it('a switch turned on while the clean-up runs: the clean-up stops once the manager exists, and the manager copies only once the clean-up has ended', async () => {
    let release!: () => void
    h.cleanUpGate = new Promise<void>((r) => { release = r })
    initSessionHelper(() => {})
    const { stop } = h.cleanUps[0]
    expect(stop()).toBe(false)
    h.settings = { agentSessionsThroughHelper: true }
    applySessionHelperSettings()
    expect(h.made).toHaveLength(1)
    expect(stop()).toBe(true)
    const copyAfter = h.made[0].deps.copyAfter as Promise<void>
    expect(copyAfter).toBeInstanceOf(Promise)
    let ended = false
    void copyAfter.then(() => { ended = true })
    await new Promise((r) => setTimeout(r, 10))
    expect(ended).toBe(false)
    release()
    await copyAfter
    expect(ended).toBe(true)
  })
})

describe("which tabs the update dialog is told an update keeps", () => {
  it('with no helper this run: nothing is kept, and nothing is made or read', () => {
    initSessionHelper(() => {})
    expect(sessionsKeptThroughUpdate({ agents: ['abcdef0123456789abcdef01'], terminals: ['abcdef0123456789abcdef11'] })).toEqual({ agents: [], terminals: [] })
    expect(h.made).toHaveLength(0)
    expect(h.savedStateReads).toBe(0)
  })

  it("with the helper on: the manager is asked about every tab once, and the ids it keeps are answered by the kind the dialog asked under; it lets go of nothing", () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    const kept = sessionsKeptThroughUpdate({
      agents: ['abcdef0123456789abcdef01', 'abcdef0123456789abcdef02', 'abcdef0123456789abcdef21'],
      terminals: ['abcdef0123456789abcdef11', 'abcdef0123456789abcdef12'],
    })
    // The fake manager keeps the ids that end in 1: two agent tabs of the three, one terminal of the two.
    expect(kept).toEqual({ agents: ['abcdef0123456789abcdef01', 'abcdef0123456789abcdef21'], terminals: ['abcdef0123456789abcdef11'] })
    expect(m.tabsKeptThroughUpdate).toHaveBeenCalledTimes(1)
    expect([...(m.tabsKeptThroughUpdate.mock.calls[0][0] as ReadonlySet<string>)].sort()).toEqual([
      'abcdef0123456789abcdef01', 'abcdef0123456789abcdef02', 'abcdef0123456789abcdef11', 'abcdef0123456789abcdef12', 'abcdef0123456789abcdef21',
    ])
    expect(m.releaseForUpdate).not.toHaveBeenCalled()
    expect(h.savedStateReads).toBe(0)
  })
})

describe("what THIS update keeps, said to the cover before the hand-over (2.1.3-beta.42, WAIT42 PR 5)", () => {
  it('with no helper this run: none, and nothing is made or read', () => {
    initSessionHelper(() => {})
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }] }
    expect(keptThroughThisUpdate()).toBe(0)
    expect(h.made).toHaveLength(0)
    expect(h.savedStateReads).toBe(0)
  })

  it("with the helper on: the tabs the saved file names are asked of the manager once, by the update's own rule, and it lets go of nothing", () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }, { id: 'abcdef0123456789abcdef02' }, { id: 'abcdef0123456789abcdef11' }] }
    expect(keptThroughThisUpdate({ discarded: false })).toBe(2)
    expect(keptThroughThisUpdate()).toBe(2)
    expect([...(m.tabsKeptThroughUpdate.mock.calls[0][0] as ReadonlySet<string>)].sort()).toEqual(['abcdef0123456789abcdef01', 'abcdef0123456789abcdef02', 'abcdef0123456789abcdef11'])
    expect(m.releaseForUpdate).not.toHaveBeenCalled()
  })

  it('"Close sessions" (discarded) keeps nothing, whatever the saved file holds, and the manager is not asked', () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }] }
    expect(keptThroughThisUpdate({ discarded: true })).toBe(0)
    expect(m.tabsKeptThroughUpdate).not.toHaveBeenCalled()
  })

  it('a file that does not read, or one with no tab, keeps none; a manager that throws answers none (a word on a cover never stops an update)', () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    h.savedState = new Error('session-state.json did not parse')
    expect(keptThroughThisUpdate()).toBe(0)
    h.savedState = null
    expect(keptThroughThisUpdate()).toBe(0)
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }] }
    m.tabsKeptThroughUpdate.mockImplementationOnce(() => { throw new Error('the manager failed') })
    expect(keptThroughThisUpdate()).toBe(0)
  })
})

describe('an app update on Windows (plan section B2)', () => {
  it('with no helper this run (both switches off, no crash mark): the release and the reclaim do nothing, and nothing is made or read', async () => {
    initSessionHelper(() => {})
    expect(h.made).toHaveLength(0)
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }] }
    expect(await releaseHeldTerminalsForUpdate()).toBe(0)
    expect(() => reclaimReleasedTerminals()).not.toThrow()
    expect(h.made).toHaveLength(0)
    expect(h.current).toBeNull()
    expect(h.savedStateReads).toBe(0)
  })

  it('with the helper on: the manager is told the tabs in the saved file, and the reclaim reaches it', async () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    // Ids as the file holds them; anything that is not an id is no tab.
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }, { id: 'abcdef0123456789abcdef02' }, null, { id: 7 }, 'x'] }
    expect(await releaseHeldTerminalsForUpdate()).toBe(2)
    expect([...m.releaseForUpdate.mock.calls[0][0]]).toEqual(['abcdef0123456789abcdef01', 'abcdef0123456789abcdef02'])
    reclaimReleasedTerminals()
    expect(m.reclaim).toHaveBeenCalledTimes(1)
  })

  /** What the manager was told on each call: null (discarded) or the tab ids. */
  const toldOf = (m: (typeof h.made)[number]) => m.releaseForUpdate.mock.calls.map((c) => (c[0] === null ? null : [...(c[0] as ReadonlySet<string>)]))

  it('with no discard passed (Save, or an update with no tab open and so no dialog), the state of the saved file never reads as a discard: a cleared file, one that does not read and one with no tab in it are each an empty set (section B3, PR review)', async () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    // "Don't open" on the resume prompt cleared the file, and no tab was opened since.
    h.savedState = null
    expect(await releaseHeldTerminalsForUpdate()).toBe(0)
    h.savedState = new Error('session-state.json did not parse')
    expect(await releaseHeldTerminalsForUpdate({ discarded: false })).toBe(0)
    h.savedState = { sessions: [] }
    expect(await releaseHeldTerminalsForUpdate({})).toBe(0)
    expect(toldOf(m)).toEqual([[], [], []])
  })

  it('"Close sessions" on the update dialog passes the discard: the manager is told no set at all, whatever the saved file holds, a remote left running in it too (section B3, PR review)', async () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    const m = h.made[0]
    // With a remote left running, "Close sessions" writes a file with no tab
    // and that remote in it, instead of clearing it.
    h.savedState = { sessions: [], detachedRemotes: [{ configId: 'a-remote' }] } as { sessions: unknown[] }
    expect(await releaseHeldTerminalsForUpdate({ discarded: true })).toBe(0)
    h.savedState = null
    expect(await releaseHeldTerminalsForUpdate({ discarded: true })).toBe(0)
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }] }
    expect(await releaseHeldTerminalsForUpdate({ discarded: true })).toBe(0)
    // An unreadable file: the user's explicit choice still wins.
    h.savedState = new Error('session-state.json did not parse')
    expect(await releaseHeldTerminalsForUpdate({ discarded: true })).toBe(0)
    expect(toldOf(m)).toEqual([null, null, null, null])
  })

  it('the ends the manager sent are waited for before the update goes on, UPDATE_END_WAIT_MS at most (PR review)', async () => {
    vi.useFakeTimers()
    try {
      h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
      initSessionHelper(() => {})
      h.savedState = { sessions: [] }
      let answered!: () => void
      h.updateEnds = new Promise<void>((r) => { answered = r })
      let done = false
      void releaseHeldTerminalsForUpdate().then(() => { done = true })
      await vi.advanceTimersByTimeAsync(UPDATE_END_WAIT_MS - 1)
      expect(done).toBe(false)
      answered()
      await vi.advanceTimersByTimeAsync(0)
      expect(done).toBe(true)
      // One that never answers holds it UPDATE_END_WAIT_MS at most.
      h.updateEnds = new Promise<void>(() => { /* never */ })
      done = false
      void releaseHeldTerminalsForUpdate().then(() => { done = true })
      await vi.advanceTimersByTimeAsync(UPDATE_END_WAIT_MS - 1)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(done).toBe(true)
      expect(UPDATE_END_WAIT_MS).toBeLessThanOrEqual(1500)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a normal quit waits briefly for the holders', () => {
  const quitEvent = () => ({ preventDefault: vi.fn() })

  it('nothing through the helper (or no helper this run): the quit is not held', () => {
    const e = quitEvent()
    holdQuitForSessionHelper(e, () => { throw new Error('no exit expected') })
    expect(e.preventDefault).not.toHaveBeenCalled()
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    shutdownSessionHelper()
    holdQuitForSessionHelper(e, () => { throw new Error('no exit expected') })
    expect(e.preventDefault).not.toHaveBeenCalled()
  })

  it('held once until every holder answered, then the app exits; a second will-quit passes', async () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    let answer!: () => void
    h.quitAnswer = new Promise<void>((r) => { answer = r })
    shutdownSessionHelper()
    const e = quitEvent()
    const exit = vi.fn()
    holdQuitForSessionHelper(e, exit)
    expect(e.preventDefault).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(exit).not.toHaveBeenCalled()
    answer()
    await new Promise((r) => setTimeout(r, 0))
    expect(exit).toHaveBeenCalledTimes(1)
    const again = quitEvent()
    holdQuitForSessionHelper(again, exit)
    expect(again.preventDefault).not.toHaveBeenCalled()
  })

  it('a holder that never answers holds the quit for QUIT_WAIT_MS at most', async () => {
    vi.useFakeTimers()
    try {
      h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
      initSessionHelper(() => {})
      h.quitAnswer = new Promise<void>(() => { /* never */ })
      shutdownSessionHelper()
      const exit = vi.fn()
      holdQuitForSessionHelper(quitEvent(), exit)
      await vi.advanceTimersByTimeAsync(QUIT_WAIT_MS - 1)
      expect(exit).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(exit).toHaveBeenCalledTimes(1)
      expect(QUIT_WAIT_MS).toBeLessThanOrEqual(1500)
    } finally {
      vi.useRealTimers()
    }
  })
})

// 2.1.3-beta.40, lane QSTALL40 (issue 808, round 2): the will-quit hold also waits for the terminals the quit killed to report that they ended, so
// node-pty's exit call is not left to run while Node frees its environment (the abort in the crash dumps of the Snap runs). The answer is the
// process-gone point's (killedEndsWait, tests/unit/sessions/killed-ends-wait.test.ts); this is the hold's use of it, with the real session directory.
describe('a normal quit also waits, for a moment, for the terminals it killed to report that they ended', () => {
  const quitEvent = () => ({ preventDefault: vi.fn() })
  let n = 0
  /** A killed terminal: its run is ending, its exit not reported; `exit` reports it, as node-pty does. */
  async function killedTerminal() {
    const dir = await import('../../../src/main/sessions/session-directory')
    const gone = await import('../../../src/main/sessions/process-gone')
    const cbs: Array<(e: { exitCode: number }) => void> = []
    const proc = { pid: 8_100_000 + ++n, onExit: (cb: (e: { exitCode: number }) => void) => { cbs.push(cb); return { dispose() {} } } }
    const id = `quit-killed-${n}`
    const run = dir.adoptRun(id, { ptyProcess: proc as never, window: {} as never, agent: null, appStartedCli: false })
    gone.armSessionExit(run, () => {})
    dir.dropRun(id, 'ending')
    return { exit: () => { for (const cb of [...cbs]) cb({ exitCode: 0 }) } }
  }
  const turn = () => new Promise((r) => setTimeout(r, 0))

  it('a killed terminal that has not reported its end holds the quit until it does, then the app exits', async () => {
    const t = await killedTerminal()
    const e = quitEvent()
    const exit = vi.fn()
    holdQuitForSessionHelper(e, exit)
    expect(e.preventDefault, 'held').toHaveBeenCalledTimes(1)
    await turn()
    expect(exit, 'its end is not reported').not.toHaveBeenCalled()
    t.exit()
    await turn()
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('with the helper\'s holders too: the app exits only when they and the terminal have answered', async () => {
    h.settings = { ...AGENTS_OFF, plainTerminalsThroughHelper: true }
    initSessionHelper(() => {})
    let answer!: () => void
    h.quitAnswer = new Promise<void>((r) => { answer = r })
    shutdownSessionHelper()
    const t = await killedTerminal()
    const exit = vi.fn()
    holdQuitForSessionHelper(quitEvent(), exit)
    answer()
    await turn()
    expect(exit, 'the holders answered, the terminal has not ended').not.toHaveBeenCalled()
    t.exit()
    await turn()
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('a terminal that never reports holds the quit for KILLED_END_WAIT_MS at most', async () => {
    vi.useFakeTimers()
    try {
      const gone = await import('../../../src/main/sessions/process-gone')
      await killedTerminal()
      const exit = vi.fn()
      holdQuitForSessionHelper(quitEvent(), exit)
      await vi.advanceTimersByTimeAsync(gone.KILLED_END_WAIT_MS - 1)
      expect(exit).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(exit).toHaveBeenCalledTimes(1)
      expect(gone.KILLED_END_WAIT_MS).toBeLessThanOrEqual(1500)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('index.ts calls the wiring at the right moments', () => {
  it('the tab note on every save, the switch on every settings save, the start before any tab, the end after every PTY', async () => {
    const { readFileSync } = await vi.importActual<typeof import('fs')>('fs')
    const { resolve } = await vi.importActual<typeof import('path')>('path')
    const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const save = src.indexOf("ipcMain.handle('session:save'")
    expect(src.indexOf('noteSessionHelperTabs(state)', save) - save).toBeLessThan(300)
    expect(src).toContain("try { applySessionHelperSettings() } catch (err) { logError('[main] session helper settings apply failed:', err) }")
    expect(src).toContain('helper: () => sessionHelperServiceState(),')
    const monitor = src.indexOf('setPtyIntegrityMonitor(ptyMonitor)')
    const init = src.indexOf('initSessionHelper(pushDiagnostics)')
    expect(monitor).toBeGreaterThan(0)
    expect(init).toBeGreaterThan(monitor)
    const kill = src.indexOf('    killAllPty()\n')
    const end = src.indexOf('shutdownSessionHelper()', kill)
    expect(kill).toBeGreaterThan(0)
    expect(end - kill).toBeLessThan(200)
    expect(src.match(/shutdownSessionHelper\(\)/g)).toHaveLength(1)
    // The will-quit hold, beside the before-quit that runs the teardown.
    const beforeQuit = src.indexOf("app.on('before-quit', (e) => closeCoordinator.onBeforeQuit(() => e.preventDefault()))")
    const willQuit = src.indexOf("app.on('will-quit', (e) => holdQuitForSessionHelper(e))")
    expect(beforeQuit).toBeGreaterThan(0)
    expect(willQuit - beforeQuit).toBeLessThan(300)
    expect(willQuit).toBeGreaterThan(beforeQuit)
    // 2.1.3-beta.38 (RECP3 PR 3): the window's one span listener feeds the
    // watchdog and the session helper's running mark, set whether or not the
    // watchdog started.
    expect(src.match(/setWindowSpanListener\(/g)).toHaveLength(1)
    expect(src).toContain('setWindowSpanListener((sinceMs) => { noteWindowSpan(sinceMs); noteSessionHelperWindow(sinceMs) })')
  })
})

describe("Claude Code sessions' hooks: the version of Claude Code the form of their entries follows (2.1.3-beta.40, OPT40 PR 8)", () => {
  const target = { helperPath: 'C:/h/aicc-helper.exe', store: 'C:/h/store', sid: 'ag0123456789abcdef0123456789abcd', launcher: 'git-bash' }
  type Claude = { claudeVersion?: () => string | null; useHelperHooks?: (id: string, t: unknown, onSwitched?: (back: () => boolean) => void, version?: string | null) => unknown }
  const claude = (): Claude => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    return (h.made[0].deps.hooks as Record<string, Claude>).claude
  }

  it('the app answers the version it has read so far, at once: no probe, no wait', () => {
    const c = claude()
    expect(c.claudeVersion).toBeTypeOf('function')
    h.cliVersion = null
    expect(c.claudeVersion!()).toBeNull()
    h.cliVersion = '2.1.139'
    expect(c.claudeVersion!()).toBe('2.1.139')
    h.cliVersion = '2.1.138'
    expect(c.claudeVersion!()).toBe('2.1.138')
    // Read from what the app already has (the cache), each time asked.
    expect(h.peekCli).toHaveBeenCalledTimes(3)
  })

  it('the switch is given the version it was passed, and a switch with none is the call as before', () => {
    const c = claude()
    expect(c.useHelperHooks!('abcdef0123456789abcdef02', target, undefined, '2.1.139')).toBe('switched')
    expect(h.switchHooks).toHaveBeenLastCalledWith({ settingsPath: 'C:/Users/u/.claude/settings-abcdef0123456789abcdef02.json', sessionId: 'abcdef0123456789abcdef02', target, claudeVersion: '2.1.139' })
    expect(c.useHelperHooks!('abcdef0123456789abcdef03', target, undefined, null)).toBe('switched')
    expect(h.switchHooks).toHaveBeenLastCalledWith({ settingsPath: 'C:/Users/u/.claude/settings-abcdef0123456789abcdef03.json', sessionId: 'abcdef0123456789abcdef03', target, claudeVersion: null })
    const onSwitched = vi.fn()
    c.useHelperHooks!('abcdef0123456789abcdef04', target, onSwitched, '2.1.150')
    expect(h.switchHooks).toHaveBeenLastCalledWith({ settingsPath: 'C:/Users/u/.claude/settings-abcdef0123456789abcdef04.json', sessionId: 'abcdef0123456789abcdef04', target, claudeVersion: '2.1.150', onSwitched })
  })

  it('with no source handed over the version is unknown (the shell form), and main hands over the one it reads, before the helper starts', async () => {
    const c = claude()
    setClaudeVersionSource(() => null)
    expect(c.claudeVersion!()).toBeNull()
    // Main's own source line (index.ts reads the version already; this file names none of the harness code outside its package).
    const { readFileSync } = await vi.importActual<typeof import('fs')>('fs')
    const { resolve } = await vi.importActual<typeof import('path')>('path')
    const src = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n')
    const set = src.indexOf('setClaudeVersionSource(peekClaudeCliVersion)')
    const init = src.indexOf('initSessionHelper(pushDiagnostics)')
    expect(set).toBeGreaterThan(0)
    expect(init - set).toBeLessThan(200)
    expect(src.match(/setClaudeVersionSource\(/g)).toHaveLength(1)
    const wiring = readFileSync(resolve(__dirname, '../../../src/main/session-helper/app-wiring.ts'), 'utf8')
    expect(wiring).not.toMatch(/claude-cli-version/)
  })

  it('2.1.3-beta.43 (ADR-061): whether a launch\'s tool events may go by http is the package\'s answer, asked of the tab\'s own settings file', async () => {
    type Post = { toolPostRefusal?: (id: string, launch: { cwd: string; env: Record<string, string>; version: string | null }) => Promise<string | null> }
    const c = claude() as unknown as Post
    const refusal = vi.fn(async () => null as string | null)
    const was = h.providers.claude
    h.providers.claude = { ...(was as object), heldToolPost: { refusal } }
    const launch = { cwd: 'C:\\\\work', env: { USERPROFILE: 'C:\\\\Users\\\\u' }, version: '2.1.278' }
    expect(await c.toolPostRefusal!('abcdef0123456789abcdef05', launch)).toBeNull()
    expect(refusal).toHaveBeenCalledWith({ settingsPath: 'C:/Users/u/.claude/settings-abcdef0123456789abcdef05.json', ...launch })
    // A package that declares none: its tool events stay commands.
    h.providers.claude = was
    expect(await c.toolPostRefusal!('abcdef0123456789abcdef05', launch)).toBe('its package sends no tool event by http')
    expect((h.made[0].deps.hooks as Record<string, Post>).codex.toolPostRefusal).toBeUndefined()
  })

  it('Codex has no such question: its hooks go by its launch, not its settings file', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    const codex = (h.made[0].deps.hooks as Record<string, Claude>).codex
    expect(codex.claudeVersion).toBeUndefined()
  })
})

describe("Claude Code sessions' hooks through the holder (2.1.3-beta.8, plan section A4)", () => {
  it('the manager gets hooks for Claude Code sessions by their settings file and (2.1.3-beta.18) Codex sessions by their launch, each with the kinds its own package declares and wired to the session signals module', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    const hooks = h.made[0].deps.hooks as Record<string, { taking: () => boolean; useHelperHooks?: (id: string, t: unknown) => unknown; kinds?: () => readonly string[] | undefined; byLaunch?: true; keptOnGateway?: true; event: (id: string, e: unknown) => void; ended: (id: string) => void }>
    expect(Object.keys(hooks).sort()).toEqual(['claude', 'codex'])
    // Whether hook events are taken now is the session signals module's live answer.
    h.helperTaking.mockReturnValueOnce(false)
    expect(hooks.claude.taking()).toBe(false)
    expect(hooks.claude.taking()).toBe(true)
    expect(h.helperTaking).toHaveBeenCalledTimes(2)
    const target = { helperPath: 'C:/h/aicc-helper.exe', store: 'C:/h/store', sid: 'ag0123456789abcdef0123456789abcd', launcher: 'git-bash' }
    expect(hooks.claude.useHelperHooks!('abcdef0123456789abcdef01', target)).toBe('switched')
    // No version given: the call as it was before 2.1.3-beta.40 (the shell form).
    expect(h.switchHooks).toHaveBeenCalledWith({ settingsPath: 'C:/Users/u/.claude/settings-abcdef0123456789abcdef01.json', sessionId: 'abcdef0123456789abcdef01', target })
    const e = { seq: 1, kind: 'Stop', payload: { hook_event_name: 'Stop' } }
    hooks.claude.event('abcdef0123456789abcdef01', e)
    expect(h.helperEvent).toHaveBeenCalledWith('abcdef0123456789abcdef01', e)
    hooks.claude.ended('abcdef0123456789abcdef01')
    expect(h.helperEnded).toHaveBeenCalledWith('abcdef0123456789abcdef01')
    // By its settings file, not its launch; kept at an update only with its
    // hook events through its holder.
    expect(hooks.claude.byLaunch).toBeUndefined()
    expect(hooks.claude.keptOnGateway).toBeUndefined()
    // Its kinds are the ones the Claude Code package declares, read from the
    // registered package at each call (none registered: none).
    h.providers = {}
    expect(hooks.claude.kinds!()).toBeUndefined()
    h.providers = { claude: { heldHookKinds: ['Stop', 'PreToolUse'] }, codex: { heldHookKinds: ['SessionStart'] } }
    expect(hooks.claude.kinds!()).toEqual(['Stop', 'PreToolUse'])
    h.providers = {}

    // Codex: no settings file to switch; the kinds its package declares go in
    // its launch, and one kept with its hooks on the gateway is still kept.
    expect(hooks.codex.useHelperHooks).toBeUndefined()
    expect(hooks.codex.byLaunch).toBe(true)
    expect(hooks.codex.keptOnGateway).toBe(true)
    h.providers = {}
    expect(hooks.codex.kinds!()).toBeUndefined()
    h.providers = { codex: {} }
    expect(hooks.codex.kinds!()).toBeUndefined()
    h.providers = { claude: { heldHookKinds: ['Stop'] }, codex: { heldHookKinds: ['SessionStart', 'PermissionRequest'] } }
    expect(hooks.codex.kinds!()).toEqual(['SessionStart', 'PermissionRequest'])
    h.providers = {}
    h.helperTaking.mockReturnValueOnce(false)
    expect(hooks.codex.taking()).toBe(false)
    const ce = { seq: 2, kind: 'PermissionRequest', payload: { hook_event_name: 'PermissionRequest' } }
    hooks.codex.event('abcdef0123456789abcdef02', ce)
    expect(h.helperEvent).toHaveBeenCalledWith('abcdef0123456789abcdef02', ce)
    hooks.codex.ended('abcdef0123456789abcdef02')
    expect(h.helperEnded).toHaveBeenCalledWith('abcdef0123456789abcdef02')
  })
})

describe('the Conductor tools through the holder (2.1.3-beta.11, plan section B2)', () => {
  type Tools = { serve: (id: string, link: unknown) => boolean; serving: () => boolean; useRelayConfig?: (id: string, r: unknown) => unknown; relayLaunch?: (id: string, l: unknown, r: unknown) => unknown }
  const relay = { helperPath: 'C:/h/aicc-helper.exe', store: 'C:/h/store', sid: 'ag0123456789abcdef0123456789abcd' }

  it('the manager gets the tool functions for Claude Code and Codex: the tool host serves the streams while it is started; Claude Code switches its MCP config file, Codex its launch, through its package', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    const tools = h.made[0].deps.tools as Record<string, Tools>
    expect(Object.keys(tools).sort()).toEqual(['claude', 'codex'])
    for (const t of Object.values(tools)) {
      // Serving is the tool host's live state: its port.
      h.mcpPort = 0
      expect(t.serving()).toBe(false)
      h.mcpPort = 19333
      expect(t.serving()).toBe(true)
      const link = { send() {}, take() {}, close() {} }
      h.serveStream.mockReturnValueOnce(false)
      expect(t.serve('abcdef0123456789abcdef01', link)).toBe(false)
      expect(h.serveStream).toHaveBeenLastCalledWith('abcdef0123456789abcdef01', link)
    }
    // Claude Code: its own file, through the writer; no launch form.
    expect(tools.claude.relayLaunch).toBeUndefined()
    expect(tools.claude.useRelayConfig!('abcdef0123456789abcdef01', relay)).toBe('switched')
    expect(h.switchMcp).toHaveBeenCalledWith({ configPath: 'C:/Users/u/.claude/mcp-abcdef0123456789abcdef01.json', sessionId: 'abcdef0123456789abcdef01', relay })
    // Codex: its package's relay form; no package, or none offered, keeps the loopback route.
    expect(tools.codex.useRelayConfig).toBeUndefined()
    const launch = { file: 'C:/c/codex.exe', args: ['-m', 'x'], env: {} }
    h.providers = {}
    expect(tools.codex.relayLaunch!('abcdef0123456789abcdef02', launch, relay)).toEqual({ refused: 'no-tools' })
    h.providers = { codex: {} }
    expect(tools.codex.relayLaunch!('abcdef0123456789abcdef02', launch, relay)).toEqual({ refused: 'no-tools' })
    const heldToolLaunch = vi.fn(() => ({ args: ['-m', 'x', '--relay'] }))
    h.providers = { codex: { heldToolLaunch } }
    expect(tools.codex.relayLaunch!('abcdef0123456789abcdef02', launch, relay)).toEqual({ args: ['-m', 'x', '--relay'] })
    expect(heldToolLaunch).toHaveBeenCalledWith('abcdef0123456789abcdef02', launch, relay)
    h.providers = {}
  })
})

describe("a held Codex session's screen reads (2.1.3-beta.14, plan section B2)", () => {
  // 2.1.3-beta.31 (plan section 3.4): Claude Code's sessions
  // too, so a held tab's paste and canvas markers read its holder's screen.
  it("the manager gets the screen reads, with the title, for Claude Code's and Codex's sessions only", () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    expect(h.made[0].deps.screens).toEqual({ claude: true, codex: true })
  })
})

// 2.1.3-beta.37 (lane TRAY37): the helper's tray icon watches this app's
// process, and its menu opens the installed app; a dev run has none to open.
describe('the tray icon (2.1.3-beta.37)', () => {
  it('the manager gets this process for the tray icon, and the installed app to open only when packaged', async () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    expect(h.made[0].deps.tray).toEqual({ appPid: process.pid, open: null })
    const { app } = await import('electron')
    const packaged = app as unknown as { isPackaged: boolean }
    packaged.isPackaged = true
    try {
      h.current = null
      initSessionHelper(() => {})
      expect(h.made).toHaveLength(2)
      expect(h.made[1].deps.tray).toEqual({ appPid: process.pid, open: process.execPath })
    } finally {
      packaged.isPackaged = false
    }
  })
})

describe('the take-over of a session an update kept running (2.1.3-beta.17, plan section B1)', () => {
  it('the manager is told to take over Claude Code\'s and Codex\'s kept sessions, reads the saved tabs from the saved file when asked, and only Claude Code\'s tool streams given back say the tool list changed', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    const deps = h.made[0].deps as { takeOver?: unknown; savedTabs?: () => ReadonlySet<string>; tools: Record<string, { listsAgain?: boolean; serve: (id: string, link: unknown, opts?: { toolsChanged?: boolean }) => boolean }> }
    expect(deps.takeOver).toEqual({ claude: true, codex: true })
    // The saved file is read only when the manager asks.
    expect(h.savedStateReads).toBe(0)
    h.savedState = { sessions: [{ id: 'abcdef0123456789abcdef01' }, { id: 'abcdef0123456789abcdef02' }] }
    expect(deps.savedTabs!()).toEqual(new Set(['abcdef0123456789abcdef01', 'abcdef0123456789abcdef02']))
    // 2.1.3-beta.38: a saved file that does not read, or is missing, says
    // nothing (null): the session helper's records decide.
    h.savedState = new Error('does not read')
    expect(deps.savedTabs!()).toBeNull()
    h.savedState = null
    expect(deps.savedTabs!()).toBeNull()
    // P20 (c): Claude Code lists its tools again on being told; Codex does not. The word is the provider package's own
    // (ProviderRemoteLaunch.listsToolsAgain), the one a tab on a machine asks too.
    h.providers = { claude: { remoteLaunch: { listsToolsAgain: true } }, codex: { remoteLaunch: {} } }
    expect(deps.tools.claude.listsAgain).toBe(true)
    expect(deps.tools.codex.listsAgain).toBeUndefined()
    const link = { send() {}, take() {}, close() {} }
    deps.tools.claude.serve('abcdef0123456789abcdef01', link, { toolsChanged: true })
    expect(h.serveStream).toHaveBeenLastCalledWith('abcdef0123456789abcdef01', link, { toolsChanged: true })
    deps.tools.claude.serve('abcdef0123456789abcdef01', link)
    expect(h.serveStream).toHaveBeenLastCalledWith('abcdef0123456789abcdef01', link)
  })

  // PARI42 PR 6 (the review's nit): "this CLI lists its tools again" was declared twice, here and on the package. One source: the package.
  it('whether a CLI lists its tools again is read from the provider package, not written here: a package that does not say so is not told', () => {
    h.settings = { agentSessionsThroughHelper: true }
    initSessionHelper(() => {})
    const deps = h.made[0].deps as { tools: Record<string, { listsAgain?: boolean }> }
    h.providers = { claude: { remoteLaunch: {} }, codex: { remoteLaunch: { listsToolsAgain: true } } }
    expect(deps.tools.claude.listsAgain, 'no word on the package: not told').toBeUndefined()
    expect(deps.tools.codex.listsAgain, 'the word on the package: told').toBe(true)
    h.providers = {}
    expect(deps.tools.claude.listsAgain, 'a provider that is not registered: not told').toBeUndefined()
  })
})

// 2.1.3-beta.38 (crash recovery phase 3): when the saved file is missing or
// does not read after a run that did not quit, the session load answers the
// tabs the session helper's records name, each entry read by the saved file's
// own reader; a saved file that reads is answered as it is. Mutant: let the
// records override a saved file that reads (the second case is red).
describe('the session load from the session helper\'s records (2.1.3-beta.38)', () => {
  const A = 'abcdef0123456789abcdef41'
  const B = 'abcdef0123456789abcdef42'
  const CONV_A = '019dd000-0001-7000-8000-00000000004a'
  const record = (label: string, tab: Record<string, unknown> | undefined, conversation: string | null, at: number) => ({ session: `ag${label}`, label, provider: 'claude', conversation, account: null, hookFolder: null, folder: 'C:\\Users\\someone\\project', ...(tab ? { tab } : {}), at })
  let loaded: Set<string>[]
  const helperWith = (records: unknown[]) => {
    loaded = []
    h.current = { tabsFromRecords: () => records, tabsLoaded: (ids: Set<string>) => { loaded.push(ids) } }
  }

  it('the saved file gives nothing: the records\' tab entries, each read by the saved file\'s reader, with the record\'s conversation as its resume target', async () => {
    helperWith([record(A, { id: A, label: 'One' }, CONV_A, 5), record(B, { id: B, label: 'Two' }, null, 9)])
    const state = await loadOrHelperRecords(async () => null)()
    expect(state).toEqual({
      sessions: [
        { provider: 'claude', id: A, label: 'One', readBy: 'migrateConfigToProviderShape', resumeUuid: CONV_A, resumeCwd: 'C:\\Users\\someone\\project' },
        { provider: 'claude', id: B, label: 'Two', readBy: 'migrateConfigToProviderShape' },
      ],
      activeSessionId: A,
      savedAt: 9,
    })
    expect(loaded).toEqual([new Set([A, B])])
  })

  it('a saved file that reads is answered as it is: the records never override it', async () => {
    helperWith([record(A, { id: A, label: 'One' }, CONV_A, 5), record(B, { id: B, label: 'Two' }, null, 9)])
    const fromFile = { sessions: [{ id: A, label: 'From the file' }], activeSessionId: A, savedAt: 1 }
    const state = await loadOrHelperRecords(async () => fromFile as never)()
    expect(state).toBe(fromFile)
    // The session kept for the tab the file does not name is ended (tabsLoaded).
    expect(loaded).toEqual([new Set([A])])
  })

  it('no record with a tab entry (none, or an older record): nothing answered; an entry not of its record\'s tab is left out', async () => {
    helperWith([record(A, undefined, CONV_A, 5), record(B, { id: A, label: 'Not its tab' }, null, 9)])
    expect(savedStateFromHelperRecords()).toBeNull()
    expect(await loadOrHelperRecords(async () => null)()).toBeNull()
    expect(loaded).toEqual([new Set()])
    h.current = null
    expect(savedStateFromHelperRecords()).toBeNull()
  })
})
