// Hook events through the session helper (2.1.3-beta.8, plan section A4): a
// Claude Code session the helper holds sends its hook events (PreToolUse too,
// from 2.1.3-beta.14) through its holder, and the session helper manager hands
// each to the session signals module (helperHookEvent). Some cases below still
// give one session events through both transports (a PreToolUse through the
// gateway, as before 2.1.3-beta.14). Such an event must get what
// the hooks gateway gives its own, then the same fan-out:
//  - the same recorded payloads, fed through the gateway (HooksGateway's own
//    ingest, the code the utility process runs) and through the helper path,
//    give the same window HOOKS_EVENT (four fields) and the same consumer
//    calls (the redaction and the bounding included);
//  - a crafted transcript_path is refused by sanitiseTranscriptPath and logged
//    by its length only; a usable one reaches the transcript route;
//  - events the holder dropped (`lost`) are logged once per session;
//  - an event is taken only while the gateway would take its own (on and
//    listening), read at each event, so intake follows the gateway's real
//    state and not what a toggle once answered.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { BrowserWindow, ipcMain } from 'electron'
import type { HookEvent, HookEventSignal } from '../../../src/shared/hook-types'
import { IPC } from '../../../src/shared/ipc-channels'
import { logWarn } from '../../../src/main/debug-logger'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
// The hooks master switch's handler reads the live sessions; none here.
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))

const { HooksGateway } = await import('../../../src/main/hooks/hooks-gateway')
const { HooksGatewayProxy } = await import('../../../src/main/services/hooks-gateway-proxy')
const { setGateway } = await import('../../../src/main/hooks/index')
const signals = await import('../../../src/main/session-signals/hooks')
const { startSessionSignals, onHookEvent, helperHookEvent, beginHelperHooks, endHelperHooks, hooksHeard } = await import('../../../src/main/session-signals')
const { registerHooksHandlers } = await import('../../../src/main/ipc/hooks-handlers')
const { routeAttentionEvent, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { _emitForTest: trackEffort, _resetEffort } = await import('../../../src/main/effort-tracker')
const { _resetBackgroundContextForTest, backgroundStoresForTest, workAtWork } = await import('../../../src/main/background-context')
const { CanvasMarkerQueue } = await import('../../../src/main/canvas/canvas-marker-queue')
const { composeProviders } = await import('../../../src/main/providers/compose')

// The packages' own words say what a hook event means (attention-source.ts).
composeProviders()

const SID = 'abcdef0123456789abcdef01'
const TRANSCRIPT = 'C:\\Users\\someone\\.claude\\projects\\C--work-app\\8f0c2b1e-5d4a-4c3b-9a2f-1e0d9c8b7a65.jsonl'
const SK = `sk-ant-api03-${'A'.repeat(48)}`
const GHP = `ghp_${'b'.repeat(36)}`

/** Recorded payloads, as Claude Code writes them on a hook's standard input
 *  (and in a hook POST's body): one of each kind the helper carries, with
 *  secrets the redactor must take out, a body the feed must bound, and one
 *  the hook mode cut. */
const RECORDED: Array<Record<string, unknown>> = [
  {
    session_id: '8f0c2b1e-5d4a-4c3b-9a2f-1e0d9c8b7a65', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', permission_mode: 'default',
    hook_event_name: 'PostToolUse', tool_name: 'Edit',
    tool_input: { file_path: 'C:\\work\\app\\src\\config.ts', old_string: 'const key = ""', new_string: `const key = "${SK}"` },
    tool_response: { filePath: 'C:\\work\\app\\src\\config.ts', success: true, structuredPatch: `${'+ line of the diff\n'.repeat(900)}password: hunter2hunter2 ${GHP}` },
  },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash' },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', hook_event_name: 'UserPromptSubmit', prompt: `use the token ${GHP} to push` },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', hook_event_name: 'SessionStart', source: 'startup' },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', hook_event_name: 'Stop', stop_hook_active: false },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, hook_event_name: 'SubagentStop', agent_type: 'reviewer' },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, hook_event_name: 'StopFailure', error: 'overloaded_error' },
  // A tool name over the 128-character limit, and a top-level file path long
  // enough that the summary (`<tool> <file>`) is cut at 256.
  { session_id: '8f0c', transcript_path: TRANSCRIPT, hook_event_name: 'PostToolUse', tool_name: `mcp__${'t'.repeat(295)}`, file_path: `C:\\work\\app\\${'d'.repeat(1000)}.ts` },
  { session_id: '8f0c', transcript_path: TRANSCRIPT, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { cut: 26 }, tool_response: { cut: 102402 }, cut: true },
]

let emit: ReturnType<typeof vi.fn>
let routed: Array<[string, string]>
let seen: Array<[HookEvent, string]>
let gw: InstanceType<typeof HooksGateway>
let secret: string

beforeEach(() => {
  signals._resetHookSignalsForTest()
  vi.mocked(logWarn).mockClear()
  vi.mocked(ipcMain.handle).mockClear()
  emit = vi.fn()
  routed = []
  seen = []
  // As src/main/index.ts wires it: one emit for the gateway and the module,
  // and the gateway's transcript path through the module.
  gw = new HooksGateway({ defaultPort: 0, emit, onTranscriptPath: (sid, p) => signals.transcriptPath(sid, p, 'gateway') })
  secret = gw.registerSession(SID)
  // On and listening, as the gateway is whenever a session's hooks were
  // switched to the helper (no port is bound here).
  vi.spyOn(gw, 'status').mockReturnValue({ enabled: true, listening: true, port: 19334 })
  setGateway(gw)
  startSessionSignals({ onTranscriptPath: (sid, p) => routed.push([sid, p]), emit })
  onHookEvent((e, source) => { seen.push([e, source]) })
})

afterEach(() => { vi.restoreAllMocks() })

/** One body through the gateway's own ingest, as a hook POST. */
async function viaGateway(payload: Record<string, unknown>): Promise<void> {
  const r = await gw._handleRequestForTest({ remoteAddress: '127.0.0.1', url: `/hook/${SID}`, headers: { 'x-ccc-hook-token': secret }, body: JSON.stringify(payload) })
  expect(r.status).toBe(200)
}
const feedEvents = () => emit.mock.calls.filter((c) => c[0] === IPC.HOOKS_EVENT).map((c) => c[1] as HookEventSignal)

describe('a helper event gets what the gateway gives its own', () => {
  it('the same recorded payloads give the same HOOKS_EVENT and the same consumer calls, redacted and bounded alike', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const bounded: number[] = []
    for (const payload of RECORDED) {
      emit.mockClear()
      seen.length = 0
      routed.length = 0
      await viaGateway(payload)
      helperHookEvent(SID, { kind: payload.hook_event_name as string, payload: structuredClone(payload) })
      const [fromGateway, fromHelper] = feedEvents()
      const what = String(payload.hook_event_name)
      expect(fromHelper, what).toEqual(fromGateway)
      expect(seen.map(([e, source]) => source), what).toEqual(['gateway', 'helper'])
      expect(seen[1][0], what).toEqual(seen[0][0])
      // The transcript route heard both, the same path.
      expect(routed, what).toEqual([[SID, TRANSCRIPT], [SID, TRANSCRIPT]])
      // The window gets four fields and nothing of the body; and, where the event says what still runs (a program started
      // afresh: nothing), the counts by kind.
      const startedAfresh = payload.hook_event_name === 'SessionStart' && payload.source === 'startup'
      expect(fromHelper.running, what).toEqual(startedAfresh ? { agents: 0, shells: 0, watchers: 0 } : undefined)
      expect(Object.keys(fromHelper).filter((k) => k !== 'running').sort(), what).toEqual(typeof fromHelper.agentId === 'string' ? ['agentId', 'event', 'sessionId', 'ts'] : ['event', 'sessionId', 'ts'])
      // No secret reached the window or a consumer.
      const sent = JSON.stringify([fromHelper, seen.map(([e]) => e)])
      expect(sent, what).not.toContain(SK)
      expect(sent, what).not.toContain(GHP)
      expect(sent, what).not.toContain('hunter2hunter2')
      // The scalars lifted from the body are bounded on the helper path too: the consumers get them.
      const fromConsumer = seen[1][0]
      expect(fromConsumer.toolName?.length ?? 0, what).toBeLessThanOrEqual(128)
      expect(fromConsumer.summary!.length, what).toBeLessThanOrEqual(256)
      if (typeof payload.file_path === 'string') {
        expect(fromConsumer.toolName).toBe(`mcp__${'t'.repeat(123)}`)
        expect(fromConsumer.summary).toHaveLength(256)
        expect(fromConsumer.summary!.endsWith('…')).toBe(true)
      }
      bounded.push(Buffer.byteLength(JSON.stringify(fromConsumer.payload)))
    }
    // The large body was bounded for the consumers (and the hooks process's transport), as the gateway bounds it.
    expect(bounded[0]).toBeLessThanOrEqual(8192)
    expect(bounded).toHaveLength(RECORDED.length)
  })

  // The canvas marker queue tells the main agent's turn
  // from its agents' tool calls by the agent id feedEntryOf lifts, so a held
  // session's events must carry the same one as the gateway's. Payloads as
  // C1's hold 1 read them on Claude Code 2.1.330: a Workflow agent's
  // PreToolUse carries agent_id and agent_type after permission_mode; the
  // main agent's carries neither.
  it('the agent id is lifted alike on both transports, before redaction; the main agent\'s events carry none', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const base = { session_id: '8f0c2b1e-5d4a-4c3b-9a2f-1e0d9c8b7a65', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app', prompt_id: 'p1', permission_mode: 'default' }
    const cases: Array<[Record<string, unknown>, string | undefined]> = [
      [{ ...base, agent_id: 'a29cfab6678f85d73', agent_type: 'workflow-subagent', effort: { level: 'high' }, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'C:\\work\\app\\a.ts' }, tool_use_id: 't1' }, 'a29cfab6678f85d73'],
      [{ ...base, agent_id: 'aac60e49fb296beb6', agent_type: 'general-purpose', hook_event_name: 'SubagentStart' }, 'aac60e49fb296beb6'],
      [{ ...base, effort: { level: 'high' }, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { prompt: `use ${GHP}` }, tool_use_id: 't2' }, undefined],
      // Not a usable id: no agent id at all, as for the main agent.
      [{ ...base, agent_id: '', hook_event_name: 'PostToolUse', tool_name: 'Read' }, undefined],
      [{ ...base, agent_id: 42, hook_event_name: 'PostToolUse', tool_name: 'Read' }, undefined],
      // Bounded as the tool name is.
      [{ ...base, agent_id: 'a'.repeat(300), hook_event_name: 'PostToolUse', tool_name: 'Read' }, 'a'.repeat(128)],
    ]
    for (const [payload, agentId] of cases) {
      emit.mockClear()
      seen.length = 0
      await viaGateway(payload)
      helperHookEvent(SID, { kind: payload.hook_event_name as string, payload: structuredClone(payload) })
      const [fromGateway, fromHelper] = feedEvents()
      const what = `${String(payload.hook_event_name)} ${String(payload.agent_id)}`
      expect(fromGateway.agentId, what).toBe(agentId)
      expect(fromHelper.agentId, what).toBe(agentId)
      expect('agentId' in fromHelper, what).toBe(agentId !== undefined)
      expect(fromHelper, what).toEqual(fromGateway)
      // Every consumer (the canvas marker queue's wiring among them) gets it.
      expect(seen.map(([e]) => e.agentId), what).toEqual([agentId, agentId])
    }
  })
})

describe('the transcript path, the lost count, and the master switch', () => {
  it('a crafted transcript_path is refused by sanitiseTranscriptPath and logged by its length only; the event still goes on', () => {
    const crafted: unknown[] = [
      `${TRANSCRIPT}\u0000.png`,
      `${TRANSCRIPT}\n[hooks] forged log line`,
      `C:\\${'a'.repeat(5000)}.jsonl`,
      '',
      42,
      { path: TRANSCRIPT },
    ]
    for (const tp of crafted) {
      vi.mocked(logWarn).mockClear()
      seen.length = 0
      helperHookEvent(SID, { kind: 'Stop', payload: { hook_event_name: 'Stop', transcript_path: tp } })
      expect(routed, String(tp)).toEqual([])
      expect(seen, String(tp)).toHaveLength(1)
      const lines = vi.mocked(logWarn).mock.calls.map((c) => String(c[0]))
      expect(lines, String(tp)).toHaveLength(1)
      expect(lines[0]).toMatch(/^\[hooks\] dropped an unusable transcript_path from the session helper sid=abcdef0123456789abcdef01 type=\w+ length=(\d+|n\/a)$/)
      if (typeof tp === 'string' && tp.length > 0) expect(lines[0]).not.toContain(tp.slice(0, 20))
    }
  })

  it('the events the holder dropped are logged once per session, and again after its run ended', () => {
    beginHelperHooks(SID)
    helperHookEvent(SID, { kind: 'Notification', payload: { hook_event_name: 'Notification' }, lost: 44 })
    helperHookEvent(SID, { kind: 'Stop', payload: { hook_event_name: 'Stop' }, lost: 3 })
    helperHookEvent(SID, { kind: 'Stop', payload: { hook_event_name: 'Stop' } })
    const lostLines = () => vi.mocked(logWarn).mock.calls.map((c) => String(c[0])).filter((l) => l.includes('dropped') && l.includes('hook event'))
    expect(lostLines()).toEqual([`[hooks] the session helper dropped 44 hook event(s) of ${SID} while the app was not attached`])
    expect(seen).toHaveLength(3)
    endHelperHooks(SID)
    beginHelperHooks(SID)
    helperHookEvent(SID, { kind: 'Stop', payload: { hook_event_name: 'Stop' }, lost: 2 })
    expect(lostLines()).toHaveLength(2)
  })

  it("taken only while the gateway is on and listening, read at each event: a start that gave up waiting, then a late bind, an off, and a child's restart", async () => {
    // The switch's status goes to every window; there is none here.
    Object.assign(BrowserWindow, { getAllWindows: () => [] })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      // The gateway as production runs it: the proxy in main, its child out of
      // process (a transport the test answers for; no child is forked).
      const proxy = new HooksGatewayProxy({ transport: { post: () => {}, onMessage: () => {}, kill: () => {} }, defaultPort: 19334, emit })
      setGateway(proxy)
      registerHooksHandlers(proxy)
      const toggle = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === IPC.HOOKS_TOGGLE)![1] as (e: unknown, req: { enabled: boolean }) => Promise<{ enabled: boolean; listening: boolean }>
      beginHelperHooks(SID)
      const taken = () => {
        seen.length = 0
        emit.mockClear()
        routed.length = 0
        helperHookEvent(SID, { kind: 'Notification', payload: { hook_event_name: 'Notification', transcript_path: TRANSCRIPT } })
        const n = seen.length
        // Taken means all of it; not taken means none of it.
        expect(feedEvents()).toHaveLength(n)
        expect(routed).toHaveLength(n)
        return n === 1
      }
      // Wanted on, its child not bound yet: none.
      expect(taken()).toBe(false)
      // A toggle on whose child does not bind within the proxy's 4 s wait
      // answers not listening: still none.
      const on = toggle(null, { enabled: true })
      await vi.advanceTimersByTimeAsync(4000)
      expect(await on).toMatchObject({ enabled: true, listening: false })
      expect(taken()).toBe(false)
      // The child binds later (a slow fork under load): taken, with no toggle.
      proxy.handleChildMessage({ type: 'bound', port: 19334, pid: 4242 })
      expect(taken()).toBe(true)
      // One of the session's own gateway events (its PreToolUse), as the child forwards it.
      proxy.registerSession(SID)
      proxy.handleChildMessage({ type: 'event', entry: { sessionId: SID, event: 'PreToolUse', toolName: 'Bash', summary: 'Bash', payload: {}, ts: 1 } })
      expect(hooksHeard(SID)).toBe(true)
      // Off: none taken, and nothing counts as heard: what came before the
      // switch says nothing about the run after it.
      await toggle(null, { enabled: false })
      expect(hooksHeard(SID)).toBe(false)
      expect(taken()).toBe(false)
      expect(hooksHeard(SID)).toBe(false)

      // On again, and bound at once: taken.
      const again = toggle(null, { enabled: true })
      proxy.handleChildMessage({ type: 'bound', port: 19334, pid: 4243 })
      expect(await again).toMatchObject({ enabled: true, listening: true })
      expect(taken()).toBe(true)
      // The child died and is restarted (not listening until it binds again): none, then taken.
      proxy.rebindTransport({ post: () => {}, onMessage: () => {}, kill: () => {} })
      expect(taken()).toBe(false)
      proxy.handleChildMessage({ type: 'bound', port: 19334, pid: 4244 })
      expect(taken()).toBe(true)
      expect(hooksHeard(SID)).toBe(true)
      endHelperHooks(SID)
      proxy.unregisterSession(SID)
      expect(hooksHeard(SID)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('at boot with the hooks switch saved off (a gateway that was never started, so never listening), nothing is taken', () => {
    setGateway(new HooksGateway({ defaultPort: 0, emit }))
    emit.mockClear()
    helperHookEvent(SID, { kind: 'Stop', payload: { hook_event_name: 'Stop', transcript_path: TRANSCRIPT } })
    expect(seen).toEqual([])
    expect(feedEvents()).toEqual([])
    expect(routed).toEqual([])
    expect(hooksHeard(SID)).toBe(false)
  })
})

// 2.1.3-beta.43 (ADR-061): the two tool events are posted to the holder by
// http, faster than the process that carries every other kind, so a
// subagent's first tool event may come before its SubagentStart, and a
// Notification may come after the PostToolUse that followed it. The readers of
// hook events end in the same state either way.
describe('a tool event posted by http may overtake an event sent by command', () => {
  const main = { session_id: 'c1', transcript_path: TRANSCRIPT, cwd: 'C:\\work\\app' }
  const agent = { ...main, agent_id: 'a1', agent_type: 'reviewer' }
  const p = (kind: string, base: object, more: object = {}): Record<string, unknown> => ({ ...base, hook_event_name: kind, ...more })
  const high = { effort: { level: 'high' } }
  const low = { effort: { level: 'low' } }
  let seq = 0

  /** The readers, fed as main wires them, and what each holds at the end. */
  function readers() {
    signals._resetHookSignalsForTest()
    _resetAttentionSourceForTest()
    _resetEffort()
    _resetBackgroundContextForTest()
    startSessionSignals({ onTranscriptPath: () => {}, emit: () => {} })
    const efforts: string[] = []
    vi.spyOn(BrowserWindow, 'getAllWindows').mockReturnValue([{ webContents: { send: (_c: string, m: { effortLevel: string }) => efforts.push(m.effortLevel) } }] as never)
    const needs: boolean[] = []
    const written: string[] = []
    const queue = new CanvasMarkerQueue({ write: (_s, line) => written.push(line), setTimer: () => () => {} })
    onHookEvent((e) => trackEffort(e))
    onHookEvent((e) => routeAttentionEvent(e, { push: (_s, yes) => needs.push(yes) }))
    onHookEvent((e) => queue.noteHookEvent(e.sessionId, e.event, { agentId: e.agentId, toolName: e.toolName }))
    const send = (payload: Record<string, unknown>) => helperHookEvent(SID, { t: 'event', seq: ++seq, kind: payload.hook_event_name as string, payload } as never)
    const state = () => ({
      efforts: [...efforts],
      needsYou: needs.length > 0 && needs[needs.length - 1],
      work: workAtWork([SID]),
      stores: backgroundStoresForTest(SID),
      turnOpen: queue.isTurnOpen(SID),
      pending: queue.pendingCount(SID),
      written: [...written],
    })
    return { send, state, queue, needs }
  }

  const before = [
    p('SessionStart', main, { source: 'startup' }),
    p('UserPromptSubmit', main, { prompt: 'review it', ...high }),
    p('PreToolUse', main, { tool_name: 'Agent', tool_use_id: 't1', ...high }),
  ]
  const started = p('SubagentStart', agent)
  const first = p('PreToolUse', agent, { tool_name: 'Read', tool_use_id: 't2', ...low })
  const after = [
    p('PermissionRequest', agent, { tool_name: 'Read' }),
    p('PostToolUse', agent, { tool_name: 'Read', tool_use_id: 't2', ...low }),
    p('SubagentStop', agent, { background_tasks: [] }),
    p('PostToolUse', main, { tool_name: 'Agent', tool_use_id: 't1', ...low }),
    p('Stop', main, { background_tasks: [] }),
  ]

  it('a subagent\'s first tool event before its SubagentStart: attention, effort, the agents at work and the canvas queue end the same', () => {
    const run = (middle: Array<Record<string, unknown>>) => {
      const r = readers()
      for (const e of before) r.send(e)
      expect(r.queue.deliver(SID, 'Review #1')).toBe('queued')
      for (const e of middle) r.send(e)
      const middleState = r.state()
      for (const e of after) r.send(e)
      return { middle: middleState, end: r.state() }
    }
    const inOrder = run([started, first])
    const overtaken = run([first, started])
    expect(overtaken).toEqual(inOrder)
    expect(inOrder.middle.efforts).toEqual(['high'])
    expect(inOrder.end).toMatchObject({ needsYou: false, work: { agents: 0, workflows: 0 }, turnOpen: false, pending: 0, written: ['Review #1'] })
  })

  for (const next of ['PreToolUse', 'Stop'] as const) {
    it(`a Notification that arrives after the PostToolUse that followed it does not leave Needs you lit past the next ${next}`, () => {
      const r = readers()
      r.send(p('UserPromptSubmit', main, { prompt: 'go' }))
      r.send(p('PreToolUse', main, { tool_name: 'Bash', tool_use_id: 't3' }))
      r.send(p('PermissionRequest', main, { tool_name: 'Bash' }))
      expect(r.state().needsYou).toBe(true)
      r.send(p('PostToolUse', main, { tool_name: 'Bash', tool_use_id: 't3' }))
      expect(r.state().needsYou).toBe(false)
      r.send(p('Notification', main, { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }))
      r.send(next === 'Stop' ? p('Stop', main, { background_tasks: [] }) : p('PreToolUse', main, { tool_name: 'Read', tool_use_id: 't4' }))
      expect(r.state().needsYou).toBe(false)
    })
  }
})

// An agent's start runs in the background there, so it can arrive after that
// agent's own end, and then reaches nobody. Where a start of the agent was heard
// before its end, the next one is the agent taken up again, however soon.
describe('an agent\'s start heard after its own end, through the helper', () => {
  const OTHER = '0123456789abcdef01234567'
  let now = 0
  beforeEach(() => {
    now = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    beginHelperHooks(SID)
    beginHelperHooks(OTHER)
  })

  const send = (sid: string, kind: string, agentId?: string): void => {
    helperHookEvent(sid, { kind, payload: { hook_event_name: kind, ...(agentId !== undefined ? { agent_id: agentId } : {}) } })
  }
  /** Whether a start of `agentId` in `sid`, heard now, reaches the consumers and the window alike. */
  const startHeard = (sid: string, agentId?: string): boolean => {
    const consumed = seen.length
    const shown = feedEvents().length
    send(sid, 'SubagentStart', agentId)
    expect(feedEvents().length - shown, 'the window hears what the consumers hear').toBe(seen.length - consumed)
    return seen.length > consumed
  }

  it('is dropped within 5 s of the end; another agent\'s, another tab\'s, one with no id and one 5 s on are heard', () => {
    send(SID, 'SubagentStop', 'x1')
    send(SID, 'SubagentStop', 'x3')
    send(SID, 'SubagentStop')
    now += 4_999
    expect(startHeard(SID, 'x1')).toBe(false)
    expect(startHeard(SID, 'x2')).toBe(true)
    expect(startHeard(OTHER, 'x1')).toBe(true)
    expect(startHeard(SID)).toBe(true)
    now += 1
    expect(startHeard(SID, 'x3')).toBe(true)
  })

  it('an agent taken up again at once is heard each time, and once more after a late start of it', () => {
    const stop = onHookEvent(trackEffort)
    for (let i = 0; i < 10; i++) {
      expect(startHeard(SID, 'x1'), `start ${i}`).toBe(true)
      expect(workAtWork([SID]).agents).toBe(1)
      send(SID, 'SubagentStop', 'x1')
      now += 30
    }
    send(SID, 'SubagentStop', 'x2')
    expect(startHeard(SID, 'x2')).toBe(false)
    expect(startHeard(SID, 'x2')).toBe(true)
    stop()
  })

  it('an agent whose first start was not heard loses one start at most, however soon it goes on', () => {
    send(SID, 'SubagentStop', 'x1')
    const heardStarts = Array.from({ length: 6 }, () => {
      now += 30
      const heard = startHeard(SID, 'x1')
      now += 30
      send(SID, 'SubagentStop', 'x1')
      return heard
    })
    expect(heardStarts).toEqual([false, true, true, true, true, true])
  })

  it('a session that starts again, or compacts, forgets no agent at work', () => {
    for (const source of ['startup', 'resume', 'clear', 'compact']) {
      expect(startHeard(SID, source), source).toBe(true)
      helperHookEvent(SID, { kind: 'SessionStart', payload: { hook_event_name: 'SessionStart', source } })
      send(SID, 'SubagentStop', source)
      now += 100
      expect(startHeard(SID, source), source).toBe(true)
    }
  })

  it('a late start leaves the agent beside it counted', () => {
    trackEffort({ sessionId: SID, event: 'SessionStart', payload: {}, ts: now } as HookEvent)
    const stop = onHookEvent(trackEffort)
    startHeard(SID, 'b')
    send(SID, 'SubagentStop', 'a')
    expect(startHeard(SID, 'a')).toBe(false)
    expect(backgroundStoresForTest(SID).depthBySession).toBe(true)
    send(SID, 'SubagentStop', 'b')
    expect(backgroundStoresForTest(SID).depthBySession).toBe(false)
    stop()
  })

  // Mutation to prove this can fail: take SubagentStop alone for an agent's end.
  it.each(['StopFailure', 'Stop', 'Interrupt'])('%s that names the agent is its end too: its late start reaches nothing', (end) => {
    send(SID, end, 'a')
    expect(startHeard(SID, 'a')).toBe(false)
    expect(startHeard(SID, 'a')).toBe(true)
    // One heard at work goes on as it was: a start after its end is the agent taken up again.
    startHeard(SID, 'b')
    send(SID, end, 'b')
    expect(startHeard(SID, 'b')).toBe(true)
    // One that names no agent is the main turn's.
    send(SID, end)
    expect(startHeard(SID, 'c')).toBe(true)
  })

  // Mutations to prove this can fail: let an agent at work go at any end; answer an end as one that is late.
  it.each(['StopFailure', 'Stop', 'Interrupt'])('%s that names an agent at work reaches the consumers and the window, and lets the agent go only at its SubagentStop', (end) => {
    startHeard(SID, 'a')
    const consumed = seen.length
    const shown = feedEvents().length
    send(SID, end, 'a')
    expect([seen.length - consumed, feedEvents().length - shown]).toEqual([1, 1])
    send(SID, 'SubagentStop', 'a')
    expect(startHeard(SID, 'a')).toBe(true)
  })

  it('a clock set back holds no start for long', () => {
    send(SID, 'SubagentStop', 'x1')
    now -= 3_600_000
    expect(startHeard(SID, 'x1')).toBe(true)
  })

  it('remembers the latest 64 ends, and the latest 64 agents at work', () => {
    for (let i = 0; i < 64; i++) send(SID, 'SubagentStop', `x${i}`)
    send(SID, 'SubagentStop', 'x0')
    send(SID, 'SubagentStop', 'x64')
    expect(startHeard(SID, 'x1'), 'the oldest was let go').toBe(true)
    for (const id of ['x0', 'x2', 'x63', 'x64']) expect(startHeard(SID, id), id).toBe(false)

    // x1 is at work from above; 64 more let it go, so its end counts as one with no start heard.
    for (let i = 0; i < 64; i++) startHeard(SID, `y${i}`)
    for (const id of ['x1', 'y0']) send(SID, 'SubagentStop', id)
    expect(startHeard(SID, 'x1')).toBe(false)
    expect(startHeard(SID, 'y0')).toBe(true)
  })

  it('the ends go with the run; the same run begun again keeps them', () => {
    send(SID, 'SubagentStop', 'x1')
    beginHelperHooks(SID)
    expect(startHeard(SID, 'x1'), 'the same run').toBe(false)
    send(SID, 'SubagentStop', 'x1')
    endHelperHooks(SID)
    beginHelperHooks(SID)
    expect(startHeard(SID, 'x1'), 'a run ended and begun again').toBe(true)
  })
})
