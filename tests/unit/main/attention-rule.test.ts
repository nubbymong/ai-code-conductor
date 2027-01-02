// #861: the one rule that says when a session waits on the user, for every assistant.
// What waits is kept per session and agent (`agent_id`; none for the main one), and
// per call where the event names one. A question raises Needs you at once, and only
// what shows THAT question is over puts it out; another agent's event changes
// nothing. A finished turn waiting for the next prompt is no question.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const pushedByDefault: Array<[string, boolean]> = []
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: (s: string, v: boolean) => { pushedByDefault.push([s, v]) } }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import { routeAttentionEvent, noteScreenQuestion, _resetAttentionSourceForTest, type AttentionFacts } from '../../../src/main/attention-source'
import { walkCleanup } from '../../../src/main/sessions/release-table'
import { ClaudeProvider } from '../../../src/main/providers/claude'
import { CodexProvider } from '../../../src/main/providers/codex'
import { composeProviders } from '../../../src/main/providers/compose'
import { CODEX_OWN_PRE_WINDOW_MS } from '../../../src/main/providers/codex/hooks'
import type { HookEvent } from '../../../src/shared/hook-types'

// The packages, as the app composes them: an event one session's package says
// nothing of is read by another's word (attention-source.ts).
composeProviders()

const SID = 'ask-1'
const TURN = 't-1'

interface EvOpts { agent?: string; tool?: string; call?: string; turn?: string | null; ts?: number; payload?: Record<string, unknown> }
let clock = 0
const ev = (event: string, o: EvOpts = {}): HookEvent => {
  const turn = o.turn === null ? undefined : o.turn
  const payload = { ...(o.payload ?? {}), ...(o.tool ? { tool_name: o.tool } : {}), ...(o.call ? { tool_use_id: o.call } : {}), ...(turn ? { turn_id: turn } : {}), ...(o.agent ? { agent_id: o.agent } : {}) }
  return { sessionId: SID, event: event as HookEvent['event'], ...(o.tool ? { toolName: o.tool } : {}), ...(o.agent ? { agentId: o.agent } : {}), payload, ts: o.ts ?? ++clock }
}

function session(facts: AttentionFacts) {
  const pushed: Array<{ on: boolean; question: boolean }> = []
  const timers: Array<{ cb: () => void; ms: number; cleared: boolean }> = []
  const opts = {
    assistantOf: (id: string) => (id === SID ? facts : undefined),
    push: (_s: string, on: boolean, question?: boolean) => { pushed.push({ on, question: question === true }) },
    setTimer: (cb: () => void, ms: number) => { const t = { cb, ms, cleared: false }; timers.push(t); return t as unknown as ReturnType<typeof setTimeout> },
    clearTimer: (h: ReturnType<typeof setTimeout>) => { (h as unknown as { cleared: boolean }).cleared = true },
  }
  const send = (...events: HookEvent[]) => { for (const e of events) routeAttentionEvent(e, opts) }
  /** What the pushes since the last call said. */
  const said = (): Array<'question' | 'on' | 'off'> => pushed.splice(0).map((p) => (p.on ? (p.question ? 'question' : 'on') : 'off'))
  /** Whether the session still reads Needs you after all pushes so far. */
  let on = false
  const waits = (): boolean => { for (const p of pushed.splice(0)) on = p.on; return on }
  return { send, said, waits, opts, timers, fire: () => { for (const t of timers.splice(0)) if (!t.cleared) t.cb() } }
}

const AT_WORK = { background_tasks: [{ id: 'w1', type: 'workflow', status: 'running' }] }
const NONE_LEFT = { background_tasks: [] as unknown[] }
const SHELL_ONLY = { background_tasks: [{ id: 's1', type: 'shell', status: 'running' }] }

const ASSISTANTS: Array<[name: string, facts: AttentionFacts, turn: string | null]> = [
  ['Claude Code', new ClaudeProvider(), null],
  ['Codex', new CodexProvider(), TURN],
]

describe.each(ASSISTANTS)('one rule for a question: %s', (_name, facts, turn) => {
  beforeEach(() => { _resetAttentionSourceForTest(); pushedByDefault.length = 0; clock = 0 })
  /** A call of `agent` that asks for permission: its PreToolUse, then the request. */
  const asks = (call: string, agent?: string, tool = 'Bash'): HookEvent[] => [
    ev('PreToolUse', { agent, tool, call, turn }),
    ev('PermissionRequest', { agent, tool, turn }),
  ]
  const ran = (call: string, agent?: string, tool = 'Bash') => ev('PostToolUse', { agent, tool, call, turn })

  it('a question raises Needs you at once, and says it is a question', () => {
    const s = session(facts)
    s.send(...asks('c1'))
    expect(s.said()).toEqual(['off', 'question'])
  })

  it('another agent\'s PreToolUse, PostToolUse, failed tool and SubagentStop leave the main agent\'s question', () => {
    const s = session(facts)
    s.send(...asks('c1'))
    s.said()
    s.send(
      ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }), ev('PostToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }),
      ev('PreToolUse', { agent: 'a2', tool: 'Bash', call: 'r2', turn }), ev('PostToolUseFailure', { agent: 'a2', tool: 'Bash', call: 'r2', turn }),
      ev('SubagentStop', { agent: 'a2' }),
    )
    expect(s.said()).toEqual([])
    s.send(ran('c1'))
    expect(s.said()).toEqual(['off'])
  })

  it('the owner\'s case: the turn has ended, one agent of a workflow asks, the others keep calling tools', () => {
    const s = session(facts)
    s.send(ev('Stop', { payload: AT_WORK, turn }))
    s.send(...asks('w-c1', 'w1'))
    expect(s.said().at(-1)).toBe('question')
    for (let i = 0; i < 5; i++) {
      s.send(ev('PreToolUse', { agent: 'w2', tool: 'Read', call: `x${i}`, turn }), ev('PostToolUse', { agent: 'w2', tool: 'Read', call: `x${i}`, turn }))
      s.send(ev('PreToolUse', { agent: 'w3', tool: 'Bash', call: `y${i}`, turn }), ev('PostToolUse', { agent: 'w3', tool: 'Bash', call: `y${i}`, turn }))
    }
    s.send(ev('SubagentStop', { agent: 'w2' }), ev('SubagentStop', { agent: 'w3' }))
    expect(s.said()).toEqual([])
    s.send(ran('w-c1', 'w1'))
    expect(s.said()).toEqual(['off'])
  })

  it('the asking agent\'s own call ending clears it: run, or failed', () => {
    for (const end of ['PostToolUse', 'PostToolUseFailure']) {
      const s = session(facts)
      _resetAttentionSourceForTest()
      s.send(...asks('c1', 'a1'))
      s.said()
      s.send(ev(end, { agent: 'a1', tool: 'Bash', call: 'c1', turn }))
      expect(s.said(), end).toEqual(['off'])
    }
  })

  it('the asking agent\'s SubagentStop clears it', () => {
    const s = session(facts)
    s.send(...asks('c1', 'a1'))
    s.said()
    s.send(ev('SubagentStop', { agent: 'a1' }))
    expect(s.said()).toEqual(['off'])
  })

  it('another call of the asking agent finishing beside it leaves it', () => {
    const s = session(facts)
    s.send(ev('PreToolUse', { agent: 'a1', tool: 'Read', call: 'r0', turn }), ...asks('c1', 'a1'))
    s.said()
    s.send(ran('r0', 'a1', 'Read'))
    expect(s.said()).toEqual([])
    s.send(ran('c1', 'a1'))
    expect(s.said()).toEqual(['off'])
  })

  it('two calls of one agent side by side: the second starting and ending leaves the first one\'s question', () => {
    const s = session(facts)
    s.send(...asks('A', 'a1', 'Read'))
    s.said()
    s.send(ev('PreToolUse', { agent: 'a1', tool: 'Read', call: 'B', turn }))
    s.send(ev('Notification', { payload: { notification_type: 'permission_prompt' } }))
    s.send(ran('B', 'a1', 'Read'))
    expect(s.said()).not.toContain('off')
    s.send(ran('A', 'a1', 'Read'))
    expect(s.said()).toEqual(['off'])
  })

  /** A call of the main agent with its input, and the request for one. */
  const pre = (call: string, input?: Record<string, unknown>) => ev('PreToolUse', { tool: 'Read', call, turn, ...(input ? { payload: { tool_input: input } } : {}) })
  const request = (input?: Record<string, unknown>) => ev('PermissionRequest', { tool: 'Read', turn, ...(input ? { payload: { tool_input: input } } : {}) })

  it('two open calls of one tool where the first asks: the request is paired with the call of equal input', () => {
    const s = session(facts)
    // A request may carry the reason it asks as a description; the input is otherwise the call\'s.
    s.send(pre('A', { file_path: '/a' }), pre('B', { file_path: '/b' }), request({ file_path: '/a', description: 'outside the folder' }))
    s.said()
    s.send(ran('B', undefined, 'Read'))
    expect(s.said()).toEqual([])
    s.send(ran('A', undefined, 'Read'))
    expect(s.said()).toEqual(['off'])
  })

  it('two open calls of one tool and nothing to pair by (another machine\'s events carry no input): the end of one ends nothing', () => {
    for (const first of ['A', 'B']) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.send(pre('A'), pre('B'), request())
      s.said()
      s.send(ran(first, undefined, 'Read'))
      expect(s.said(), first).toEqual([])
      s.send(ran(first === 'A' ? 'B' : 'A', undefined, 'Read'))
      expect(s.said(), 'every call it may be about has ended').toEqual(['off'])
    }
  })

  it('a call auto mode denies ends its own question, and no other, and is open no more', () => {
    const s = session(facts)
    const denied = (call: string, agent?: string) => ev('PermissionDenied', { agent, tool: 'Bash', call, turn })
    s.send(...asks('c1', 'a1'))
    s.said()
    s.send(denied('c9', 'a1'), denied('c1', 'a2'))
    expect(s.said(), 'another call, and another agent').toEqual([])
    s.send(denied('c1', 'a1'))
    expect(s.said()).toEqual(['off'])
    // The call is over: a later request of that agent is not paired with it.
    s.send(...asks('c2', 'a1'))
    s.said()
    s.send(ran('c2', 'a1'))
    expect(s.said()).toEqual(['off'])
  })

  it('a call auto mode denies says nothing of an MCP server\'s question: a denied call never reached one', () => {
    const s = session(facts)
    s.send(ev('Elicitation', { turn }))
    s.said()
    s.send(ev('PermissionDenied', { tool: 'Bash', call: 'c3', turn }))
    expect(s.said()).not.toContain('off')
  })

  it('an input too large for another machine\'s link says only its size, which pairs nothing', () => {
    const s = session(facts)
    const sized = (cut: number) => ({ tool_input: { cut } })
    s.send(
      ev('PreToolUse', { tool: 'Read', call: 'A', turn, payload: sized(70_000) }),
      ev('PreToolUse', { tool: 'Read', call: 'B', turn, payload: sized(80_000) }),
      ev('PermissionRequest', { tool: 'Read', turn, payload: sized(80_000) }),
    )
    s.said()
    s.send(ran('B', undefined, 'Read'))
    expect(s.said(), 'the request may be either call\'s').toEqual([])
  })

  it('two questions: the mark goes with the last one', () => {
    const s = session(facts)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    s.said()
    s.send(ran('c1', 'a1'))
    expect(s.said()).toEqual([])
    s.send(ran('c2', 'a2'))
    expect(s.said()).toEqual(['off'])
  })

  it('a prompt sent answers the main agent\'s question; another agent\'s only where the CLI\'s prompts come from its user alone', () => {
    const fromTheUser = facts.attentionHooks?.promptIsAlwaysTheUsers === true
    const s = session(facts)
    s.send(...asks('c1'))
    s.said()
    s.send(ev('UserPromptSubmit', { turn }))
    expect(s.said()).toEqual(['off'])
    s.send(...asks('c2', 'a1'))
    s.said()
    s.send(ev('UserPromptSubmit', { turn }))
    expect(s.said()).toEqual(fromTheUser ? ['off'] : [])
    if (fromTheUser) return
    s.send(ran('c2', 'a1'))
    expect(s.said()).toEqual(['off'])
  })

  it('the main agent\'s turn ending answers its own question', () => {
    const s = session(facts)
    s.send(...asks('c1'))
    s.said()
    s.send(ev('Stop', { turn }))
    expect(s.said()).toEqual(['off'])
  })

  it('a turn ending with an agent still at work keeps that agent\'s question; with none left, it is over', () => {
    for (const [payload, over] of [[AT_WORK, false], [NONE_LEFT, true], [SHELL_ONLY, true], [{}, false]] as const) {
      _resetAttentionSourceForTest()
      const s = session(facts)
      s.send(...asks('c1', 'a1'))
      s.said()
      s.send(ev('Stop', { payload, turn }))
      expect(s.said(), JSON.stringify(payload)).toEqual(over ? ['off'] : [])
    }
  })

  it('an interrupt answers the main agent\'s question', () => {
    const s = session(facts)
    s.send(...asks('c1'))
    s.said()
    s.send(ev('Interrupt', { payload: { reason: 'stop' }, turn }))
    expect(s.said()).toEqual(['off'])
  })

  // Which dialog was on the screen is not guessed from the order they came in:
  // the screen says what is answered (attention-screen.test.ts).
  it('an interrupt at another agent\'s question ends neither: it names none of them', () => {
    const s = session(facts)
    s.send(...asks('c1', 'a1'), ...asks('c2', 'a2'))
    s.said()
    s.send(ev('Interrupt', { payload: { reason: 'permission_denied' }, turn }))
    expect(s.said()).toEqual([])
    s.send(ran('c2', 'a2'))
    expect(s.said(), 'the other agent\'s question may still be on the screen').toEqual([])
    s.send(ran('c1', 'a1'))
    expect(s.said()).toEqual(['off'])
  })

  it('a question of an MCP server: its Elicitation raises, its ElicitationResult clears, its notification repeats', () => {
    const s = session(facts)
    s.send(ev('PreToolUse', { tool: 'mcp__x__ask', call: 'm1', turn }), ev('Elicitation', { turn }))
    expect(s.said()).toEqual(['off', 'question'])
    s.send(ev('Notification', { payload: { notification_type: 'elicitation_dialog' } }), ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }))
    s.said()
    s.send(ev('ElicitationResult', { turn }))
    expect(s.said()).toEqual(['off'])
  })

  it('the notification that follows a request is the same question, not a second one', () => {
    const s = session(facts)
    s.send(...asks('c1', 'a1'), ev('Notification', { payload: { notification_type: 'permission_prompt' } }))
    s.said()
    s.send(ran('c1', 'a1'))
    expect(s.said()).toEqual(['off'])
  })

  it('a question told by its notification alone is the session\'s: the main agent\'s next step answers it, another agent\'s does not', () => {
    const s = session(facts)
    s.send(ev('Notification', { payload: { notification_type: 'permission_prompt' } }))
    expect(s.said()).toEqual(['question'])
    s.send(ev('PreToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }), ev('PostToolUse', { agent: 'a2', tool: 'Read', call: 'r1', turn }), ev('Stop', { payload: AT_WORK, turn }))
    expect(s.said()).toEqual([])
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c9', turn }))
    expect(s.said()).toEqual(['off'])
  })

  it('a finished turn waiting for the next prompt is no question', () => {
    const s = session(facts)
    s.send(ev('Notification', { payload: { notification_type: 'idle_prompt' } }))
    expect(s.said()).toEqual(['on'])
  })

  it('a question on the screen that no hook tells of raises it, and goes when the screen no longer shows it', () => {
    const s = session(facts)
    const state = { start: true, noneOnce: false, many: false }
    const shows = (): unknown => noteScreenQuestion(SID, { shows: 'question', unhooked: true }, 0, state, s.opts)
    const composer = (): unknown => noteScreenQuestion(SID, { shows: 'none', composer: true }, 0, state, s.opts)
    shows()
    shows()
    expect(s.said()).toEqual(['question'])
    s.send(ev('PreToolUse', { tool: 'Read', call: 'r1', turn }), ev('Stop', { turn }))
    expect(s.said()).not.toContain('off')
    composer()
    expect(s.said()).toEqual(['off'])
    composer()
    expect(s.said()).toEqual([])
  })

  it('the process ending takes its questions with it', () => {
    const s = session(facts)
    s.send(...asks('c1', 'a1'))
    walkCleanup(new Proxy({}, { get: () => () => {} }) as never, SID)
    expect(pushedByDefault).toEqual([[SID, false]])
    s.said()
    s.send(ran('c9', 'a9'))
    expect(s.said()).toEqual(['off'])
  })
})

describe('what only one CLI needs, declared by its package', () => {
  beforeEach(() => { _resetAttentionSourceForTest(); clock = 0 })
  const claude: AttentionFacts = new ClaudeProvider()
  const codex: AttentionFacts = new CodexProvider()

  it('an MCP server\'s question names no call, so its asking agent\'s next call means it is over', () => {
    const s = session(claude)
    s.send(ev('PreToolUse', { agent: 'a1', tool: 'mcp__x__ask', call: 'm1' }), ev('Elicitation', { agent: 'a1' }))
    s.said()
    s.send(ev('PreToolUse', { agent: 'a1', tool: 'Read', call: 'c2' }))
    expect(s.said()).toEqual(['off'])
  })

  it('Codex runs its calls beside a waiting approval, so another call of the same turn leaves it; a newer turn ends it', () => {
    const s = session(codex)
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c1', turn: TURN }), ev('PermissionRequest', { tool: 'Bash', turn: TURN }))
    s.said()
    s.send(ev('PreToolUse', { tool: 'apply_patch', call: 'c2', turn: TURN }))
    expect(s.said()).toEqual([])
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c3', turn: 't-2' }))
    expect(s.said()).toEqual(['off'])
  })

  it('Codex may send a request before its own call\'s PreToolUse: another open call with other input is not taken for it', () => {
    const s = session(codex)
    const call = (id: string, cmd: string) => ev('PreToolUse', { tool: 'Bash', call: id, turn: TURN, payload: { tool_input: { command: cmd } } })
    // As 0.179.0 sends one: the command, why it asks, and what it asks leave for.
    s.send(call('B', 'ls'), ev('PermissionRequest', { tool: 'Bash', turn: TURN, payload: { tool_input: { command: 'rm x', description: 'why', sandbox_permissions: 'require_escalated' } } }))
    s.send(call('C', 'pwd'), call('A', 'rm x'))
    s.said()
    s.send(ev('PostToolUse', { tool: 'Bash', call: 'B', turn: TURN }), ev('PostToolUse', { tool: 'Bash', call: 'C', turn: TURN }))
    expect(s.said()).toEqual([])
    s.send(ev('PostToolUse', { tool: 'Bash', call: 'A', turn: TURN }))
    expect(s.said()).toEqual(['off'])
  })

  /** Codex on another machine: its events carry no input, and a request may
   *  come before its own call's PreToolUse. */
  const pre = (call: string) => ev('PreToolUse', { tool: 'Bash', call, turn: TURN })
  const post = (call: string) => ev('PostToolUse', { tool: 'Bash', call, turn: TURN })
  const request = () => ev('PermissionRequest', { tool: 'Bash', turn: TURN })
  const at = (e: HookEvent, ts: number): HookEvent => ({ ...e, ts })
  /** A reading of the screen, as the watch hands it on. */
  const screenShows = (s: ReturnType<typeof session>, shows: 'question' | 'none') =>
    noteScreenQuestion(SID, { shows }, Number.MAX_SAFE_INTEGER, { start: false, noneOnce: false, many: false }, s.opts)

  it('Codex, no input: the one other call open is not taken for certain when the request came before its own PreToolUse', () => {
    for (const open of [['B'], ['B', 'C']]) {
      _resetAttentionSourceForTest()
      const s = session(codex)
      s.send(...open.map(pre), request(), pre('A'))
      s.said()
      s.send(...open.map(post))
      expect(s.said(), open.join()).toEqual([])
      s.send(post('A'))
      expect(s.said(), open.join()).toEqual(['off'])
    }
  })

  it('Codex, no input: where the other call ends before that PreToolUse, a question seen on the screen is left to the screen', () => {
    const s = session(codex)
    s.send(pre('B'), request())
    screenShows(s, 'question')
    s.said()
    s.send(post('B'))
    expect(s.said()).toEqual([])
    s.send(pre('A'), at(post('A'), 20_000))
    expect(s.said()).toEqual(['off'])
    s.send(pre('C'), request())
    screenShows(s, 'question')
    s.send(post('C'))
    s.said()
    screenShows(s, 'none')
    expect(s.said(), 'it was the asker: the screen says so').toEqual(['off'])
  })

  // With no input no PreToolUse is ever certain: each one of that agent, turn
  // and tool inside the package's window may be the request's own.
  it.each([
    ['another call starts before the request\'s own', () => [request(), pre('B'), pre('A')], ['B']],
    ['a call is open before the request and one more starts after it', () => [pre('B'), request(), pre('C'), pre('A')], ['B', 'C']],
  ])('Codex, no input: %s: the mark goes with the last of them', (_what, order, others) => {
    const s = session(codex)
    s.send(...order())
    s.said()
    s.send(...others.map(post))
    expect(s.said()).toEqual([])
    s.send(post('A'))
    expect(s.said()).toEqual(['off'])
  })

  it('Codex, no input: those joined so far end inside the window, on a question the screen has shown: the screen says', () => {
    const s = session(codex)
    s.send(request(), pre('B'))
    screenShows(s, 'question')
    s.said()
    s.send(post('B'))
    expect(s.said(), 'its own may still be to come').toEqual([])
    s.send(pre('A'), at(post('A'), 20_000))
    expect(s.said()).toEqual(['off'])
  })

  it('Codex, no input: a PreToolUse after the window is a later call\'s, and joins nothing', () => {
    const s = session(codex)
    s.send(at(request(), 1_000), at(pre('A'), 1_010), at(pre('D'), 1_001 + CODEX_OWN_PRE_WINDOW_MS))
    s.said()
    s.send(at(post('A'), 20_000))
    expect(s.said()).toEqual(['off'])
  })

  it('Codex, no input: a PreToolUse after the window, with none before it, is not taken for the asker', () => {
    const s = session(codex)
    s.send(at(request(), 1_000), at(pre('D'), 1_001 + CODEX_OWN_PRE_WINDOW_MS))
    s.said()
    s.send(at(post('D'), 20_000))
    expect(s.said()).toEqual([])
  })

  it('Codex, no input: a call of another tool inside the window is not taken for the asker, so it holds no mark', () => {
    const s = session(codex)
    s.send(request(), pre('A'), ev('PreToolUse', { tool: 'apply_patch', call: 'P', turn: TURN }))
    s.said()
    s.send(post('A'))
    expect(s.said()).toEqual(['off'])
  })

  it('a finished turn is marked after a wait only for a CLI that says nothing of its own', () => {
    const c = session(claude)
    c.send(ev('Stop'))
    expect(c.timers).toEqual([])
    const x = session(codex)
    x.send(ev('Stop', { turn: TURN }))
    expect(x.timers.map((t) => t.ms)).toEqual([60_000])
    x.fire()
    expect(x.said()).toEqual(['on'])
  })

  it('a session whose assistant is not known gets the neutral rule, never another CLI\'s habits', () => {
    const s = session({})
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c1', turn: TURN }), ev('PermissionRequest', { tool: 'Bash', turn: TURN }), ev('Stop', { turn: TURN }))
    expect(s.timers).toEqual([])
    expect(s.said()).toEqual(['off', 'question', 'off'])
  })
})
