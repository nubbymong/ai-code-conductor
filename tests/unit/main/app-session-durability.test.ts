// P3.6 (ADR-009 round 2 quality nit): the app's session durability core as
// main composes it (src/main/app-session-durability.ts), with main's live
// sources replaced: the session:load step hands the loaded state to
// pty-manager's read-back, and a save stamps the conversations main keeps.
// The core itself is session-durability.test.ts's; the read-back itself is
// launch-handoff-pty.test.ts's (kept across a relaunch).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SessionState } from '../../../src/main/session-state'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const h = vi.hoisted(() => ({
  loaded: null as unknown,
  saved: [] as unknown[],
  readBack: [] as unknown[],
  uncertain: [] as string[],
  kept: new Map<string, { uuid: string; cwd: string }>(),
  /** P3.7: main's conversation running times, and what was handed to their read-back. */
  times: [] as Array<{ id: string; ms: number; until: number }>,
  timesReadBack: [] as unknown[],
  uncertainReadBackThrows: false,
  /** The transcript binder, null when logging was off at start. */
  binder: null as null | {
    getExactResumeTarget: (id: string) => string | null
    getLatestTranscriptPath: (id: string) => string | null
    getLastExactResumeTarget: (id: string) => string | null
    retainLastExact: (open: ReadonlySet<string>) => void
    conversationUnknown: (id: string) => boolean
  },
  /** The logging worker's supervisor, null when logging is off. */
  supervisor: null as null | { query: (kind: string, args: Record<string, unknown>) => Promise<unknown[]> },
  /** The transcripts whose head can be read, by path. */
  heads: new Map<string, { uuid: string; cwd: string }>(),
  /** Every line main's app log was given (logInfo). */
  logs: [] as string[],
  /** Whether the Hooks Gateway is on (main's exact-bind source). */
  gateway: true,
  /** 2.1.3-beta.25 phase 2: the conversation each tab on another machine is on (remote-helper). */
  remote: new Map<string, { uuid: string; cwd: string }>(),
}))

vi.mock('../../../src/main/remote-helper', () => ({
  remoteTabResumeTarget: (id: string) => h.remote.get(id),
}))
vi.mock('../../../src/main/session-state', () => ({
  loadSessionState: () => h.loaded,
  saveSessionState: (s: unknown) => { h.saved.push(s); return true },
}))
vi.mock('../../../src/main/pty-manager', () => ({
  getKeptCodexConversation: (id: string) => h.kept.get(id),
  uncertainCodexConversationIds: () => [...h.uncertain],
  rememberUncertainCodexConversationsFrom: (state: unknown) => { h.readBack.push(state); if (h.uncertainReadBackThrows) throw new Error('unreadable') },
}))
vi.mock('../../../src/main/conversation-running-time', () => ({
  conversationRunningTimesForSave: () => [...h.times],
  rememberConversationRunningTimesFrom: (state: unknown) => { h.timesReadBack.push(state) },
}))
vi.mock('../../../src/main/hooks', () => ({ isExactBindSourceActive: () => h.gateway }))
vi.mock('../../../src/main/logging/logging-service', () => ({ getTranscriptBinder: () => h.binder, getLogSupervisor: () => h.supervisor }))
vi.mock('../../../src/main/logging/transcript-discovery', () => ({ resolveResumeTargetFromTranscript: (p: string) => h.heads.get(p) ?? null }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (msg: string) => { h.logs.push(msg) }, logWarn: () => {} }))

const { createAppSessionDurability, readConversationRecord } = await import('../../../src/main/app-session-durability')
const { claimConfigLaunch, _resetConfigLaunchClaimsForTest } = await import('../../../src/main/launch-one-at-a-time')
const { registerProvider, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core/registry')

const CONV = '019dd000-0001-7000-8000-0000000000e1'

beforeEach(() => {
  _resetConfigLaunchClaimsForTest()
  h.loaded = null
  h.saved = []
  h.readBack = []
  h.uncertain = []
  h.kept.clear()
  h.times = []
  h.timesReadBack = []
  h.logs = []
  h.uncertainReadBackThrows = false
  h.binder = null
  h.gateway = true
  h.supervisor = null
  h.heads.clear()
  h.remote.clear()
  // Which tabs a save may give a conversation is each session's own provider's answer (recordedByTranscriptBinder).
  _resetProviderRegistryForTest()
  registerProvider({ id: 'claude', recordedByTranscriptBinder: true } as never)
  registerProvider({ id: 'codex' } as never)
})

describe('the app\'s session durability core, as main composes it', () => {
  // The session:load IPC is this core's load step, so the read-back runs on
  // it; through loadNewest, which then takes each Claude
  // tab's newer conversation record.
  it('index.ts: session:load returns sessionDurability.loadNewest()', () => {
    const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8')
    // 2.1.3-beta.34: the handler may first wait for the durable saves (its own pin
    // is in session-clear-owed-restart.test.ts); what it returns is loadNewest().
    expect(index).toMatch(/ipcMain\.handle\('session:load', async \(\) => \{\s*(?:await durableSavesSettled\(\d[\d_]*\)\s*)?return sessionDurability\.loadNewest\(\)\s*\}\)/)
  })

  // The binder's move of a tab to another conversation
  // reaches the core's save on a move.
  it('index.ts: initLogging hands the binder sessionDurability.persistOnMove', () => {
    const index = readFileSync(resolve(__dirname, '../../../src/main/index.ts'), 'utf8')
    expect(index).toMatch(/const onConversationMoved = \(sessionId: string\) => \{ sessionDurability\.persistOnMove\(sessionId\) \}\r?\n\s*initLogging\(\{ emit: emitWithMerge, dbPath: [^}]*, onConversationMoved \}\)/)
  })

  it('load: the saved state is returned, and handed to main\'s read-back once', () => {
    const state = { sessions: [], activeSessionId: null, savedAt: 1 } as unknown as SessionState
    h.loaded = state
    const d = createAppSessionDurability()
    expect(d.load()).toBe(state)
    expect(h.readBack).toEqual([state])
    // P3.7: and to the read-back of the conversations' running time.
    expect(h.timesReadBack).toEqual([state])
  })

  it('load: the running times are read back even when the uncertain list cannot be', () => {
    const state = { sessions: [], activeSessionId: null, savedAt: 1 } as unknown as SessionState
    h.loaded = state
    h.uncertainReadBackThrows = true
    const d = createAppSessionDurability()
    expect(d.load()).toBe(state)
    expect(h.timesReadBack).toEqual([state])
  })

  it('load with nothing saved: null, and the read-back is handed null', () => {
    const d = createAppSessionDurability()
    expect(d.load()).toBeNull()
    expect(h.readBack).toEqual([null])
  })

  it('save: a session is stamped with the conversation main keeps for it, and main\'s list of uncertain claims is saved with it', () => {
    h.kept.set('s1', { uuid: CONV, cwd: 'C:/p' })
    h.uncertain = [CONV]
    const d = createAppSessionDurability()
    expect(d.saveEnriched({ sessions: [{ id: 's1', provider: 'codex' }], activeSessionId: 's1', savedAt: 1 } as unknown as SessionState)).toBe(true)
    expect(h.saved).toHaveLength(1)
    expect(h.saved[0]).toMatchObject({ sessions: [{ id: 's1', resumeUuid: CONV, resumeCwd: 'C:/p' }], codexUncertainConversations: [CONV] })
  })

  // 2.1.3-beta.25 plan phase 2, fix round 1 (finding 6): a Codex tab on
  // another machine keeps its conversation across the app's restart: the
  // save writes the one its hook events named there (with its folder there),
  // which the restored tab's spawn hands back (pty-manager-route-codex.test.ts).
  it('save: a Codex tab on another machine is stamped with the conversation its hook events named there', () => {
    h.remote.set('r1', { uuid: CONV, cwd: '/home/ops/work' })
    const d = createAppSessionDurability()
    expect(d.saveEnriched({ sessions: [{ id: 'r1', provider: 'codex', sessionType: 'ssh' }, { id: 'r2', provider: 'codex', sessionType: 'ssh' }], activeSessionId: 'r1', savedAt: 1 } as unknown as SessionState)).toBe(true)
    expect(h.saved[0]).toMatchObject({ sessions: [{ id: 'r1', resumeUuid: CONV, resumeCwd: '/home/ops/work' }, { id: 'r2' }] })
    expect((h.saved[0] as SessionState).sessions[1]).not.toHaveProperty('resumeUuid')
  })

  it('save: main\'s running time of each conversation is saved with it (P3.7)', () => {
    h.times = [{ id: CONV, ms: 61_000, until: 5 }]
    const d = createAppSessionDurability()
    expect(d.saveEnriched({ sessions: [], activeSessionId: null, savedAt: 1 } as unknown as SessionState)).toBe(true)
    expect(h.saved[0]).toMatchObject({ conversationRunningTimes: [{ id: CONV, ms: 61_000, until: 5 }] })
  })

  // P3.13 round 1 (M1): the sessions this load brings back keep their right to
  // run beside another copy of a config that is not Multi Spawn, read from the
  // saved state by main (never a flag the renderer sends). The gate itself is
  // launch-one-at-a-time.test.ts's; the spawn handler's is
  // pty-spawn-one-at-a-time-rights.test.ts's.
  /** A gate whose live copies are the ones the test names. */
  function gate(liveIds: string[] = []) {
    const live = new Set<string>(liveIds)
    return { live, deps: { savedConfigs: () => [{ id: 'c1', label: 'App Dev', allowMultiSpawn: false }], isLive: (id: string) => live.has(id) } }
  }
  /** The gate's answer as the refusal, or null when the spawn may go ahead. */
  const ask = (id: string, deps: ReturnType<typeof gate>['deps']) => {
    const c = claimConfigLaunch(id, { configId: 'c1' }, deps)
    return 'refused' in c ? c.refused : null
  }

  it('load: the saved sessions are the ones the one-at-a-time rule lets run, and a new tab is still refused', () => {
    h.loaded = { sessions: [{ id: 'r1', configId: 'c1' }, { id: 'r2', configId: 'c1' }], activeSessionId: null, savedAt: 1 } as unknown as SessionState
    createAppSessionDurability().load()
    const { live, deps } = gate()
    for (const id of ['r1', 'r2']) { expect(ask(id, deps)).toBeNull(); live.add(id) }
    expect(ask('n1', deps)).toMatchObject({ code: 'already-running' })
  })

  it('load: the remotes left running are restored too, and only the first load of the run seeds', () => {
    h.loaded = { sessions: [], activeSessionId: null, savedAt: 1, detachedRemotes: [{ sessionId: 'd1', configId: 'c1' }] } as unknown as SessionState
    createAppSessionDurability().load()
    h.loaded = { sessions: [{ id: 'later', configId: 'c1' }], activeSessionId: null, savedAt: 2 } as unknown as SessionState
    createAppSessionDurability().load()
    const { live, deps } = gate()
    expect(ask('other', deps)).toBeNull(); live.add('other')
    expect(ask('d1', deps)).toBeNull()
    expect(ask('later', deps)).toMatchObject({ code: 'already-running' })
  })

  it('load: a read of the other records that fails does not stop the seeding', () => {
    h.loaded = { sessions: [{ id: 'r1', configId: 'c1' }], activeSessionId: null, savedAt: 1 } as unknown as SessionState
    h.uncertainReadBackThrows = true
    createAppSessionDurability().load()
    const { live, deps } = gate()
    expect(ask('other', deps)).toBeNull(); live.add('other')
    expect(ask('r1', deps)).toBeNull()
  })

  it('load with nothing saved seeds nothing and does not use up the one seeding of the run', () => {
    createAppSessionDurability().load()
    h.loaded = { sessions: [{ id: 'r1', configId: 'c1' }], activeSessionId: null, savedAt: 1 } as unknown as SessionState
    createAppSessionDurability().load()
    const { live, deps } = gate()
    expect(ask('other', deps)).toBeNull(); live.add('other')
    expect(ask('r1', deps)).toBeNull()
  })
})

// A session saved with no target after its spawn took the
// restored one carries the target it was last saved with only while the Hooks
// Gateway is on, so that a move to another conversation would reach main as a
// new bind (the binder is there with Logging on or off). With it off, none.
describe("the app core carries a session's conversation only while the Hooks Gateway is on", () => {
  const T1 = { uuid: '97f30254-1111-4111-8111-111111111111', cwd: 'F:/platform_v9' }
  const restored = { sessions: [{ id: 'rune', provider: 'claude', resumeUuid: T1.uuid, resumeCwd: T1.cwd }], activeSessionId: 'rune', savedAt: 1 }
  const spawned = () => ({ sessions: [{ id: 'rune', provider: 'claude' }], activeSessionId: 'rune', savedAt: 2 }) as unknown as SessionState
  const lastTarget = () => {
    const s = (h.saved.at(-1) as SessionState).sessions[0]
    return { uuid: s.resumeUuid, cwd: s.resumeCwd }
  }

  it('the gateway on, the session not bound yet: the restored target is kept', () => {
    h.binder = { getExactResumeTarget: () => null, getLatestTranscriptPath: () => null, getLastExactResumeTarget: () => null, retainLastExact: () => {}, conversationUnknown: () => false }
    const d = createAppSessionDurability()
    d.saveEnriched(structuredClone(restored) as unknown as SessionState)
    d.saveEnriched(spawned())
    expect(lastTarget()).toEqual(T1)
  })

  it('it is the gateway\'s answer alone: a binder that says nothing does not decide it', () => {
    const d = createAppSessionDurability()
    d.saveEnriched(structuredClone(restored) as unknown as SessionState)
    d.saveEnriched(spawned())
    expect(lastTarget()).toEqual(T1)
  })

  it('the gateway off and no bind: none is carried', () => {
    h.gateway = false
    h.binder = { getExactResumeTarget: () => null, getLatestTranscriptPath: () => null, getLastExactResumeTarget: () => null, retainLastExact: () => {}, conversationUnknown: () => false }
    const d = createAppSessionDurability()
    d.saveEnriched(structuredClone(restored) as unknown as SessionState)
    d.saveEnriched(spawned())
    expect(lastTarget()).toEqual({ uuid: undefined, cwd: undefined })
  })

  // 2.1.3-beta.43: the core asks the binder whether main can know the conversation at all.
  it('a session the binder cannot know is saved with none, whatever it carried', () => {
    h.binder = { getExactResumeTarget: () => null, getLatestTranscriptPath: () => null, getLastExactResumeTarget: () => null, retainLastExact: () => {}, conversationUnknown: (id) => id === 'rune' }
    const d = createAppSessionDurability()
    d.saveEnriched(structuredClone(restored) as unknown as SessionState)
    expect(lastTarget()).toEqual({ uuid: undefined, cwd: undefined })
  })

  // The binder's last exact bind (kept after the CLI exits) decides
  // when there is no live bind, and each save tells the binder the open set.
  it("no live bind: the binder's last exact bind decides, and the open sessions are retained", () => {
    const T2 = '8923cf93-2222-4222-8222-222222222222'
    const retained: string[][] = []
    h.binder = {
      getExactResumeTarget: () => null,
      getLatestTranscriptPath: () => null,
      getLastExactResumeTarget: (id) => (id === 'rune' ? `C:/Users/u/.claude/projects/F--platform-v9/${T2}.jsonl` : null),
      conversationUnknown: () => false,
      retainLastExact: (open) => { retained.push([...open]) },
    }
    const d = createAppSessionDurability()
    d.saveEnriched(structuredClone(restored) as unknown as SessionState)
    d.saveEnriched(spawned())
    // T2's head cannot be read here (no head is readable unless a test adds
    // it) and it is not T1: none, never the older T1.
    expect(lastTarget()).toEqual({ uuid: undefined, cwd: undefined })
    expect(retained).toEqual([['rune'], ['rune']])
  })
})

// A save keeps one conversation on one tab, and the tab
// that is saved with none is named in main's app log (the line the ticket's
// "Done when" looks for). The rule itself is session-resume-enrich.test.ts's;
// this pins that main's core hands that rule the app log.
describe('the app core keeps one conversation on one tab at a save, and says so in the app log', () => {
  const X = { uuid: '5a5a5a5a-1111-4111-8111-111111111111', cwd: 'P:/repo' }
  const pathX = `P:/home/.claude/projects/P--repo/${X.uuid}.jsonl`

  it("the tab whose live run is on X keeps it, the tab that only carries X is saved with none, and the app log names that tab", () => {
    h.heads.set(pathX, { ...X })
    h.binder = {
      getExactResumeTarget: (id) => (id === 'B' ? pathX : null),
      getLatestTranscriptPath: () => null,
      getLastExactResumeTarget: () => null,
      conversationUnknown: () => false,
      retainLastExact: () => {},
    }
    const d = createAppSessionDurability()
    const tabs = { sessions: [{ id: 'A', provider: 'claude', resumeUuid: X.uuid, resumeCwd: X.cwd }, { id: 'B', provider: 'claude' }], activeSessionId: 'B', savedAt: 1 }
    expect(d.saveEnriched(tabs as unknown as SessionState)).toBe(true)
    const written = (h.saved[0] as SessionState).sessions.map((s) => ({ id: s.id, uuid: s.resumeUuid, cwd: s.resumeCwd }))
    expect(written).toEqual([{ id: 'A', uuid: undefined, cwd: undefined }, { id: 'B', uuid: X.uuid, cwd: X.cwd }])
    expect(h.logs.filter((l) => l.startsWith('[session-state] save: tab '))).toEqual([
      `[session-state] save: tab A is saved with no conversation: ${X.uuid} is tab B's (its live run is on it), and one conversation is never resumed by two tabs`,
    ])
  })
})

// The session:load step reads each Claude tab's durable
// conversation record through the logging worker's `session-conversation`
// query, and a record newer than the saved file wins. The rules themselves
// are session-crash-resume-newest.test.ts's.
describe('the app core restores each tab on its newer conversation record', () => {
  const A = { uuid: '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cwd: 'P:/repo' }
  const B = { uuid: '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb', cwd: 'P:/repo' }
  const pathB = `P:/home/.claude/projects/P--repo/${B.uuid}.jsonl`
  const saved = () => ({ sessions: [{ id: 'T', provider: 'claude', resumeUuid: A.uuid, resumeCwd: A.cwd }], activeSessionId: 'T', savedAt: 5_000 }) as unknown as SessionState

  // Main's provider registry with the app's two providers, each as it
  // declares itself: the transcript binder records the Claude Code package's
  // conversations (SessionProvider.recordedByTranscriptBinder), not the
  // other's (session-crash-resume-newest.test.ts pins the real packages).
  beforeEach(() => {
    _resetProviderRegistryForTest()
    registerProvider({ id: 'claude', recordedByTranscriptBinder: true } as never)
    registerProvider({ id: 'codex' } as never)
  })
  afterEach(() => { _resetProviderRegistryForTest() })

  it('the record is read by the tab\'s own id through the worker query', async () => {
    const query = vi.fn(async () => [{ uuid: B.uuid, path: pathB, updatedAt: 6_000 }])
    h.supervisor = { query }
    expect(await readConversationRecord('T')).toEqual({ uuid: B.uuid, path: pathB, updatedAt: 6_000 })
    expect(query).toHaveBeenCalledWith('session-conversation', { sessionId: 'T' })
  })

  it('logging off this run (no worker): no record, and nothing waits', async () => {
    expect(await readConversationRecord('T')).toBeNull()
  })

  it('a row that is not a record: none', async () => {
    h.supervisor = { query: async () => [{ uuid: B.uuid }] }
    expect(await readConversationRecord('T')).toBeNull()
    h.supervisor = { query: async () => [] }
    expect(await readConversationRecord('T')).toBeNull()
  })

  it('loadNewest: a newer record whose transcript is there wins, before anything spawns', async () => {
    h.loaded = saved()
    h.heads.set(pathB, { ...B })
    h.supervisor = { query: async () => [{ uuid: B.uuid, path: pathB, updatedAt: 6_000 }] }
    const state = await createAppSessionDurability().loadNewest()
    expect(state!.sessions[0]).toMatchObject({ resumeUuid: B.uuid, resumeCwd: B.cwd })
  })

  it('loadNewest: a record older than the saved file restores exactly as before', async () => {
    h.loaded = saved()
    h.heads.set(pathB, { ...B })
    h.supervisor = { query: async () => [{ uuid: B.uuid, path: pathB, updatedAt: 4_000 }] }
    const state = await createAppSessionDurability().loadNewest()
    expect(state).toEqual(saved())
  })

  it("loadNewest: which tabs take their record is the provider registry's answer, by each tab's own provider", async () => {
    const conv = (n: number) => ({ uuid: `${String(n).repeat(8)}-cccc-4ccc-8ccc-cccccccccccc`, cwd: 'P:/repo' })
    const at = (t: { uuid: string }) => `P:/home/.claude/projects/P--repo/${t.uuid}.jsonl`
    const [C, D, E, F, G] = [3, 4, 5, 6, 7].map(conv)
    // A Claude tab, a tab saved with no provider (the default provider's),
    // the other provider's tab and a terminal-only tab: each has a newer
    // record naming a conversation whose transcript is there.
    const loaded = () => ({
      sessions: [
        { id: 'T', provider: 'claude', resumeUuid: A.uuid, resumeCwd: A.cwd },
        { id: 'U', resumeUuid: C.uuid, resumeCwd: C.cwd },
        { id: 'X', provider: 'codex', resumeUuid: E.uuid, resumeCwd: E.cwd },
        { id: 'S', provider: 'claude', shellOnly: true },
      ],
      activeSessionId: 'T',
      savedAt: 5_000,
    }) as unknown as SessionState
    const records: Record<string, { uuid: string; cwd: string }> = { T: B, U: D, X: F, S: G }
    for (const t of [B, D, F, G]) h.heads.set(at(t), { ...t })
    const query = vi.fn(async (_kind: string, args: Record<string, unknown>) => {
      const t = records[String(args.sessionId)]
      return t ? [{ uuid: t.uuid, path: at(t), updatedAt: 6_000 }] : []
    })
    h.supervisor = { query }
    h.loaded = loaded()
    const state = await createAppSessionDurability().loadNewest()
    expect(state!.sessions.map((s) => s.resumeUuid)).toEqual([B.uuid, D.uuid, E.uuid, undefined])
    expect(query.mock.calls.map((c) => c[1].sessionId)).toEqual(['T', 'U'])
    // A registry in which no provider says so: no tab is read, every tab as saved.
    _resetProviderRegistryForTest()
    registerProvider({ id: 'claude' } as never)
    query.mockClear()
    h.loaded = loaded()
    expect(await createAppSessionDurability().loadNewest()).toEqual(loaded())
    expect(query).not.toHaveBeenCalled()
  })
})
