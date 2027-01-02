// A session card shows the MAIN session's effort only (plan 2.1.3-beta.32,
// lane L12). The owner, 2026-12-08: the side panel switched
// effort with what happened in sub flows; it must follow the main session.
//
// This replays fact F13's capture (tests/fixtures/b32-capture/linux-x64,
// README.md there): every hook input and every status line input of one
// Claude Code run in CI. The main session runs at effort high. It starts a
// background agent, then a workflow, each at effort low. A background launch's
// tool call closes at once (its PostToolUse comes back with the agent
// launched), and the main turn ends while the agent runs on, so the open-call
// rule and the started-agent count have both let go by the time the agent's
// own tool events arrive. Those events carry the agent's `agent_id` and
// `agent_type` beside the MAIN session's id and transcript, with the agent's
// own effort.
//
// Each hook input goes through the gateway's own builder (feedEntryOf, the one
// both transports use), then through the effort tracker; each status line
// input is shaped as the status line bridge shapes it, then goes through the
// status fan-out (deliverStatus). The card's effort is the last value either
// path tells the window, as the renderer applies both
// (useEffortSubscription, useStatuslineSubscription).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const h = vi.hoisted(() => ({ sent: [] as Array<{ channel: string; payload: Record<string, unknown> }> }))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ webContents: { send: (channel: string, payload: Record<string, unknown>) => h.sent.push({ channel, payload }) } }],
  },
}))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))
vi.mock('../../../src/main/model-registry-service', () => ({
  getRegistry: () => ({
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({ value, label: value })),
  }),
}))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: unknown) => d }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined, providerMembers: () => [] }))

const { _emitForTest, _resetEffort, _setEffortObserverForTest } = await import('../../../src/main/effort-tracker')
const { _resetBackgroundContextForTest } = await import('../../../src/main/background-context')
const { deliverStatus } = await import('../../../src/main/session-signals/status')
const { feedEntryOf } = await import('../../../src/main/hooks/hooks-gateway')

/** The app's own id for the tab: the hooks endpoint and the status line bridge both carry it. */
const SID = 'tab-l12-replay'
const DIR = fileURLToPath(new URL('../../fixtures/b32-capture/linux-x64/', import.meta.url))

interface Line { t: number; kind: 'hook' | 'status'; body: Record<string, unknown> }

function readLines(file: string, kind: Line['kind']): Line[] {
  return readFileSync(DIR + file, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => {
    const at = l.indexOf(' ')
    return { t: Number(l.slice(0, at)), kind, body: JSON.parse(l.slice(at + 1)) as Record<string, unknown> }
  })
}

const HOOKS = readLines('f13-hooks.txt', 'hook')
const STATUS = readLines('f13-status.txt', 'status')

/** The hooks as they were written, with each status line put before the first
 *  hook written after it. */
function asWritten(): Line[] {
  const out: Line[] = []
  const status = [...STATUS]
  for (const hook of HOOKS) {
    while (status.length > 0 && status[0].t < hook.t) out.push(status.shift() as Line)
    out.push(hook)
  }
  return [...out, ...status]
}
/** Every line by its time (the hook lines are not all in time order). */
function byTime(): Line[] {
  return [...HOOKS, ...STATUS].map((l, i) => ({ l, i })).sort((a, b) => a.l.t - b.l.t || a.i - b.i).map(({ l }) => l)
}

const fakeWin = {
  isDestroyed: () => false,
  webContents: { send: (channel: string, payload: Record<string, unknown>) => h.sent.push({ channel, payload }) },
}

/** A status line input as the bridge script hands it to the app. */
function statusOf(input: Record<string, unknown>): Record<string, unknown> {
  const m = (input.model ?? {}) as { id?: string; display_name?: string }
  const eff = input.effort as { level?: string } | undefined
  return {
    sessionId: SID,
    model: m.display_name || m.id,
    modelId: m.id,
    effortLevel: eff && eff.level,
    transcriptPath: typeof input.transcript_path === 'string' ? input.transcript_path : undefined,
  }
}

interface Told { path: 'hooks' | 'status'; effort: string; line: Line }

/** Runs lines through both paths; returns each effort the window was told. */
function replay(lines: Line[]): Told[] {
  const told: Told[] = []
  for (const line of lines) {
    const from = h.sent.length
    if (line.kind === 'hook') {
      const e = feedEntryOf(SID, String(line.body.hook_event_name), line.body)
      _emitForTest(e)
    } else {
      deliverStatus(statusOf(line.body) as never, () => fakeWin as never)
    }
    for (const s of h.sent.slice(from)) {
      if (s.channel === 'hooks:effortUpdate') told.push({ path: 'hooks', effort: String(s.payload.effortLevel), line })
      if (s.channel === 'statusline:update' && typeof s.payload.effortLevel === 'string') told.push({ path: 'status', effort: s.payload.effortLevel, line })
    }
  }
  return told
}

const cardOf = (told: Told[]): string | undefined => told[told.length - 1]?.effort

/** A main-session event of the capture, its effort changed: the user's own /effort. */
function mainEventAt(level: string): Line {
  const launch = HOOKS.find((l) => l.body.hook_event_name === 'PreToolUse' && l.body.tool_name === 'Agent') as Line
  return {
    t: launch.t,
    kind: 'hook',
    body: { ...launch.body, tool_name: 'Bash', tool_input: { command: 'true' }, tool_use_id: 'toolu_l12_main', effort: { level } },
  }
}

const isAgent = (l: Line) => typeof l.body.agent_id === 'string' && l.body.agent_id !== ''
const effortOf = (l: Line) => (l.body.effort as { level?: string } | undefined)?.level

beforeEach(() => {
  h.sent.length = 0
  _resetEffort()
  _resetBackgroundContextForTest()
  _setEffortObserverForTest(null)
})

describe('the capture holds the case (fact F13)', () => {
  it('a background agent\'s low-effort tool events arrive after its launch call closed and the main turn ended', () => {
    const lines = asWritten().filter((l) => l.kind === 'hook')
    const closed = lines.findIndex((l) => l.body.hook_event_name === 'PostToolUse' && l.body.tool_name === 'Agent')
    const mainStop = lines.findIndex((l, i) => i > closed && l.body.hook_event_name === 'Stop')
    const late = lines.filter((l, i) => i > mainStop && isAgent(l) && effortOf(l) === 'low' && l.body.hook_event_name === 'PostToolUse')
    expect(closed).toBeGreaterThan(-1)
    expect(mainStop).toBeGreaterThan(closed)
    expect(late.length).toBeGreaterThan(0)
    // The agent's event names the MAIN session and transcript: neither tells it apart.
    const start = lines.find((l) => l.body.hook_event_name === 'SessionStart') as Line
    for (const l of late) {
      expect(l.body.session_id).toBe(start.body.session_id)
      expect(l.body.transcript_path).toBe(start.body.transcript_path)
    }
  })

  it('the main session runs at high, each agent\'s tool events at low, and every status line reads high', () => {
    expect(new Set(HOOKS.filter((l) => !isAgent(l) && effortOf(l)).map(effortOf))).toEqual(new Set(['high']))
    const agentTools = HOOKS.filter((l) => isAgent(l) && /ToolUse$/.test(String(l.body.hook_event_name)))
    expect(new Set(agentTools.map((l) => l.body.agent_type))).toEqual(new Set(['general-purpose', 'workflow-subagent']))
    expect(new Set(agentTools.map(effortOf))).toEqual(new Set(['low']))
    expect(new Set(STATUS.map(effortOf))).toEqual(new Set(['high']))
  })
})

describe.each([
  ['as written', asWritten],
  ['by time', byTime],
])('replaying the capture %s', (_name, order) => {
  it('never moves the card off the main session\'s effort, on either path', () => {
    const told = replay(order())
    expect(told.filter((t) => t.path === 'hooks').length).toBeGreaterThan(0)
    expect(told.filter((t) => t.path === 'status').length).toBeGreaterThan(0)
    const off = told.filter((t) => t.effort !== 'high').map((t) => `${t.path} ${String(t.line.body.hook_event_name ?? 'status line')} ${t.effort}`)
    expect(off).toEqual([])
    expect(cardOf(told)).toBe('high')
  })

  it('the main session\'s own effort change still moves it while the background agent runs on', () => {
    const lines = order()
    // Right after the background agent's last tool event that came after the main turn ended.
    const at = lines.findIndex((l) => l.kind === 'hook' && isAgent(l) && l.body.agent_type === 'general-purpose' && l.body.hook_event_name === 'PostToolUse')
    expect(at).toBeGreaterThan(-1)
    const before = replay(lines.slice(0, at + 1))
    expect(cardOf(before)).toBe('high')
    const main = replay([mainEventAt('medium')])
    expect(main.map((t) => [t.path, t.effort])).toEqual([['hooks', 'medium']])
    const status = replay([{ t: 0, kind: 'status', body: { ...STATUS[STATUS.length - 1].body, effort: { level: 'max' } } }])
    expect(status.map((t) => [t.path, t.effort])).toEqual([['status', 'max']])
  })
})

describe('an event that names no agent keeps today\'s rules', () => {
  it('a main-session event after the capture moves the card', () => {
    replay(asWritten())
    const told = replay([mainEventAt('xhigh')])
    expect(cardOf(told)).toBe('xhigh')
  })

  it('an agent-less event inside an open launch call is still held back', () => {
    const lines = asWritten().filter((l) => l.kind === 'hook')
    const launch = lines.findIndex((l) => l.body.hook_event_name === 'PreToolUse' && l.body.tool_name === 'Workflow')
    replay(lines.slice(0, launch + 1))
    // No agent field, so only the open Workflow call holds it back, as before.
    const told = replay([mainEventAt('max')])
    expect(told).toEqual([])
  })

  it('a main thread started as a named agent (agent_type alone, no agent_id) still moves the card', () => {
    replay(asWritten())
    const ev = mainEventAt('medium')
    const told = replay([{ ...ev, body: { ...ev.body, agent_type: 'reviewer' } }])
    expect(cardOf(told)).toBe('medium')
  })
})

// What the first review of this lane found, on the same capture. The old rules
// held the main session's own effort back for as long as an agent ran in two
// ways that outlast the main turn: a SubagentStart written AFTER the main Stop
// (F13 line 16, the workflow's, minutes before its SubagentStop on line 19), and
// an agent's own Agent/Task/Workflow call, whose bracket the main thread is not
// waiting on. A hook event of this Claude Code names its agent (`agent_id`), so
// neither needs to hold anything back on the hooks path.
describe('an agent running on after the main turn ended holds nothing back (first review, lane L12)', () => {
  const hookLine = (n: number): Line => HOOKS[n - 1]
  const hookLines = (from: number, to: number): Line[] => HOOKS.slice(from - 1, to)
  /** An agent's event of the capture, made a call of another tool: the agent's own spawn call. */
  const nested = (n: number, tool: string): Line => ({
    ...hookLine(n),
    body: { ...hookLine(n).body, tool_name: tool, tool_input: {}, tool_use_id: 'toolu_l12_nested' },
  })

  it('the capture holds the case: the workflow\'s SubagentStart is written after the main Stop and its SubagentStop 130 s later', () => {
    expect(hookLine(15).body.hook_event_name).toBe('Stop')
    expect(hookLine(16).body.hook_event_name).toBe('SubagentStart')
    expect(hookLine(16).body.agent_type).toBe('workflow-subagent')
    expect(hookLine(19).body.hook_event_name).toBe('SubagentStop')
    expect(hookLine(19).t - hookLine(16).t).toBeGreaterThan(100000)
  })

  it('the main session\'s own effort change moves the card while a workflow agent started after the main Stop still runs', () => {
    replay(hookLines(1, 16))
    expect(replay([mainEventAt('medium')]).map((t) => [t.path, t.effort])).toEqual([['hooks', 'medium']])
  })

  // F13 shows `agent_id` on a SubagentStart and on every tool event an agent fires.
  // It does not show that the first means the second does, so a SubagentStart
  // alone tells nothing: the count holds the main session's event until an
  // agent's own event names its agent (line 17 here, 36 ms after the start).
  it('a SubagentStart that names its agent, with no tool event of the agent yet, still lets the count hold the main session\'s event', () => {
    replay([hookLine(1), ...hookLines(12, 16)])
    expect(hookLine(16).body.agent_id).toBeTruthy()
    expect(replay([mainEventAt('medium')])).toEqual([])
  })

  it('also when that workflow is the first agent the session has run, once its first tool event has come', () => {
    replay([hookLine(1), ...hookLines(12, 16)])
    expect(replay([hookLine(17)])).toEqual([])
    expect(replay([mainEventAt('medium')]).map((t) => [t.path, t.effort])).toEqual([['hooks', 'medium']])
  })

  it('the agent\'s own events, while it runs on, still never move it', () => {
    replay(hookLines(1, 16))
    const told = replay([...hookLines(17, 18), mainEventAt('medium'), hookLine(17), hookLine(18)])
    expect(told.map((t) => [t.path, t.effort])).toEqual([['hooks', 'medium']])
  })

  it('the status line keeps the started-agent count: its effort stays off the card until the agent stops', () => {
    replay(hookLines(1, 16))
    const status = (level: string): Line => ({ t: 0, kind: 'status', body: { ...STATUS[STATUS.length - 1].body, effort: { level } } })
    expect(replay([status('max')])).toEqual([])
    replay(hookLines(17, 19))
    expect(replay([status('max')]).map((t) => [t.path, t.effort])).toEqual([['status', 'max']])
  })

  it('an agent\'s own spawn call opens no bracket: the main session\'s effort change still moves the card', () => {
    replay(hookLines(1, 9))
    expect(replay([nested(6, 'Agent')])).toEqual([])
    expect(replay([mainEventAt('medium')]).map((t) => [t.path, t.effort])).toEqual([['hooks', 'medium']])
  })

  it('an agent\'s own spawn call closing does not close the main session\'s open Workflow call', () => {
    replay(hookLines(1, 13))
    expect(replay([nested(8, 'Agent')])).toEqual([])
    // The main thread's own Workflow call is still open, so its events are still held back.
    expect(replay([mainEventAt('max')])).toEqual([])
    replay([hookLine(14)])
    expect(replay([mainEventAt('max')]).map((t) => [t.path, t.effort])).toEqual([['hooks', 'max']])
  })
})
