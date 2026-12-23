// #882: auto mode's "Run anyway?" box reads Needs you. No hook tells of the box or of its answer: a refused call is remembered
// until the user's next prompt, the next turn's end looks at the screen once (and at its next outputs while the watch is armed),
// and Claude Code's own reading says whether the box stands above the free prompt. A question of the screen: it holds nothing.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: vi.fn() }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

const { routeAttentionEvent, startAttentionSource, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { questionScreenKey, watchKeptScreen, QUESTION_READ_DELAY_MS } = await import('../../../src/main/question-watch')
const { openSession } = await import('../../../src/main/sessions/session-directory')
const { pendingQuestions } = await import('../../../src/main/attention-state')
const { emitSessionOutput } = await import('../../../src/main/session-output')
const { walkCleanup } = await import('../../../src/main/sessions/release-table')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { setClaudeMarkerSender, resolveClaudeMarkerAnswer } = await import('../../../src/main/canvas/claude-marker-typing')
const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
const S = await import('../shared/claude-run-anyway-screens')
const screens = await import('../shared/claude-screens')
import type { PromptRefusalReader } from '../../../src/main/session-input'
import type { HookEvent } from '../../../src/shared/hook-types'
import type { Row } from '../shared/claude-screens'

const SID = 'anyway-1'
let clock = 0
const ev = (event: string, o: { agent?: string; call?: string; tool?: string; prompt?: string } = {}): HookEvent => {
  const payload = { ...(o.tool ? { tool_name: o.tool } : {}), ...(o.call ? { tool_use_id: o.call } : {}), ...(o.agent ? { agent_id: o.agent } : {}), ...(o.prompt ? { prompt: o.prompt } : {}) }
  return { sessionId: SID, event: event as HookEvent['event'], ...(o.tool ? { toolName: o.tool } : {}), ...(o.agent ? { agentId: o.agent } : {}), payload, ts: ++clock }
}
/** A command auto mode refuses, as its events come. */
const refused = (agent?: string, call = 'c1'): HookEvent[] => [ev('PreToolUse', { agent, tool: 'Bash', call }), ev('PermissionDenied', { agent, tool: 'Bash', call })]

const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const draw = (): void => { emitSessionOutput(win, SID, 'x') }
const later = (ms = QUESTION_READ_DELAY_MS + 50): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const drawn = async (): Promise<void> => { draw(); await later() }
const closed = (): void => { walkCleanup(new Proxy({}, { get: () => () => {} }) as never, SID) }

/** A Claude Code session whose screen a holder keeps (another machine's gives the same reading). */
function session() {
  let rows: Row[] = S.NO_BOX
  let cut = false
  let reads = 0
  let mark = false
  const changes: boolean[] = []
  const claude = new ClaudeProvider()
  const held = async () => ({ cols: 100, rows: rows.length, cut, title: null, lines: rows })
  const opts = {
    assistantOf: () => claude,
    push: (_s: string, on: boolean) => { if (on !== mark) changes.push(on); mark = on },
    readScreen: async (id: string) => { reads++; return claude.runScreen!.readQuestion!(id, held) },
    setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>,
    clearTimer: () => {},
  }
  closed()
  return {
    opts,
    claude,
    held,
    send: (...events: HookEvent[]) => { for (const e of events) routeAttentionEvent(e, opts) },
    shows: (next: Row[], isCut = false) => { rows = next; cut = isCut },
    reads: () => reads,
    marked: () => mark,
    changes: () => changes,
    key: (data = '\x18') => questionScreenKey(SID, data),
  }
}
const kinds = (): string[] => (pendingQuestions.get(SID) ?? []).map((q) => q.kind)

/** The main turn: a prompt, a refused command, the turn's end. */
async function blockedTurn(s: ReturnType<typeof session>, screen: Row[] = S.BOX): Promise<void> {
  s.send(ev('UserPromptSubmit', { prompt: 'clean the build folder' }), ...refused())
  s.shows(screen)
  s.send(ev('Stop'))
  await later()
}

beforeEach(() => { vi.useFakeTimers(); clock = 0 })
afterEach(() => { _resetAttentionSourceForTest(); vi.useRealTimers() })

describe('a refused command, a turn\'s end and the box on screen', () => {
  it.each([
    ['the real box in plain characters', S.BOX], ['the real box in a rounded frame', S.BOX_FRAMED], ['its second wording', S.BOX_SECOND],
  ])('raises Needs you, a question of the screen: %s', async (_how, rows) => {
    const s = session()
    await blockedTurn(s, rows)
    expect(s.marked()).toBe(true)
    expect(kinds()).toEqual(['screen'])
  })

  it.each([
    ['no box', S.NO_BOX], ['the words further up', S.FURTHER_UP], ['the words in the draft', S.IN_DRAFT],
    ['a quote block', S.QUOTE_BLOCK], ['a tool\'s output', S.IN_TOOL_OUTPUT], ['the user\'s own message', S.IN_USER_MESSAGE],
    ['another question in the prompt\'s place', screens.TOOL_QUESTION],
    ['a reply\'s row that opens with the question and names a key', S.ONE_ROW_PARAGRAPH],
  ])('raises nothing with %s', async (_how, rows) => {
    const s = session()
    await blockedTurn(s, rows)
    for (let i = 0; i < 4; i++) await drawn()
    expect(s.marked()).toBe(false)
    expect(kinds()).toEqual([])
  })

  it('refused, the box gone, a reply that speaks of it stays: no mark', async () => {
    const s = session()
    await blockedTurn(s)
    expect(s.marked()).toBe(true)
    s.shows(S.REPLY_ABOUT_IT)
    s.key('\x18d')
    await drawn()
    expect(s.marked()).toBe(false)
    s.send(ev('Stop'))
    for (let i = 0; i < 4; i++) await drawn()
    expect(s.marked()).toBe(false)
    expect(kinds()).toEqual([])
  })

  it('with nothing refused, nothing is looked at, box or no box', async () => {
    const s = session()
    s.shows(S.BOX)
    s.send(ev('UserPromptSubmit', { prompt: 'hello' }), ev('PreToolUse', { tool: 'Bash', call: 'c1' }), ev('PostToolUse', { tool: 'Bash', call: 'c1' }), ev('Stop'))
    for (let i = 0; i < 4; i++) { await drawn(); s.key(); await drawn() }
    expect(s.reads()).toBe(0)
    expect(s.marked()).toBe(false)
  })

  it('a box drawn after the turn\'s end is seen at a later output', async () => {
    const s = session()
    await blockedTurn(s, S.NO_BOX)
    expect(s.marked()).toBe(false)
    s.shows(S.BOX)
    await drawn()
    expect(s.marked()).toBe(true)
  })

  it('with no box at all the looks stop, until a key or an event', async () => {
    const s = session()
    await blockedTurn(s, S.NO_BOX)
    for (let i = 0; i < 40; i++) await drawn()
    const n = s.reads()
    expect(n).toBeLessThanOrEqual(11)
    for (let i = 0; i < 5; i++) await drawn()
    expect(s.reads()).toBe(n)
  })

  it('a turn that ends in failure looks too', async () => {
    const s = session()
    s.send(...refused())
    s.shows(S.BOX)
    s.send(ev('StopFailure'))
    await later()
    expect(s.marked()).toBe(true)
  })

  it('a sub-agent\'s command, and a workflow agent\'s, at its end', async () => {
    for (const agent of ['agent-a1', 'workflow-agent-7']) {
      const s = session()
      s.send(...refused(agent))
      s.shows(S.BOX)
      s.send(ev('SubagentStop', { agent }))
      await later()
      expect(s.marked(), agent).toBe(true)
      expect(kinds(), agent).toEqual(['screen'])
    }
  })
})

describe('what ends it', () => {
  it.each([['a sub-agent', 'agent-a2'], ['a workflow agent', 'workflow-agent-7']])('%s running on under the prompt may end: the box stands, and so does Needs you', async (_how, agent) => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('PreToolUse', { agent, tool: 'Bash', call: 'c9' }), ev('PostToolUse', { agent, tool: 'Bash', call: 'c9' }))
    await drawn()
    s.send(ev('SubagentStop', { agent }))
    for (let i = 0; i < 3; i++) await drawn()
    expect(s.marked()).toBe(true)
    expect(s.changes(), 'no flicker').toEqual([true])
    expect(kinds()).toEqual(['screen'])
  })

  it.each([['allow once', '\x18o'], ['allow for this session', '\x18y'], ['deny', '\x18d']])('%s: the box goes, and the mark with it at the next output', async (_how, keys) => {
    const s = session()
    await blockedTurn(s)
    s.key(keys)
    await drawn()
    expect(s.marked(), 'the box still drawn').toBe(true)
    s.shows(S.NO_BOX)
    s.key(keys)
    await drawn()
    expect(s.marked()).toBe(false)
    expect(kinds()).toEqual([])
  })

  it('a box that goes with no key and no event is seen gone at the next output', async () => {
    const s = session()
    await blockedTurn(s)
    s.shows(S.NO_BOX)
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('the user\'s new message, at once; nothing is looked for after it', async () => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('UserPromptSubmit', { prompt: 'never mind' }))
    expect(s.marked()).toBe(false)
    await later()
    const n = s.reads()
    s.send(ev('Stop'))
    await drawn()
    expect(s.reads()).toBe(n)
    expect(s.marked()).toBe(false)
  })

  it('the user\'s own prompt that opens with a tag ends it at once, and what was refused with it', async () => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('UserPromptSubmit', { prompt: '<div> why does this not close?' }))
    expect(s.marked()).toBe(false)
    await later()
    const n = s.reads()
    s.send(ev('Stop'))
    for (let i = 0; i < 4; i++) await drawn()
    expect(s.reads()).toBe(n)
    expect(s.marked()).toBe(false)
  })

  it.each([
    ['a task reporting back', '<task-notification><task-id>t1</task-id></task-notification>'],
    ['an agent\'s message', '<agent-message from="first-check">done</agent-message>'],
    ['a teammate\'s message', '<teammate-message teammate_id="t1">done</teammate-message>'],
    ['a task\'s report under a reminder', '<system-reminder>x</system-reminder>\n<task-notification></task-notification>'],
  ])('a prompt the CLI makes itself (%s) leaves it, and what was refused', async (_how, prompt) => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('UserPromptSubmit', { prompt }))
    await later()
    expect(s.marked()).toBe(true)
    expect(s.changes(), 'no flicker').toEqual([true])
    s.send(ev('Stop'))
    await later()
    expect(s.marked()).toBe(true)
  })

  it('a background sub-agent\'s refusal outlives the report it brings back, on this machine and on another', async () => {
    for (const prompt of ['<task-notification></task-notification>', undefined]) {
      const s = session()
      s.send(...refused('agent-a1'), ev('SubagentStop', { agent: 'agent-a1' }))
      await later()
      s.send(ev('UserPromptSubmit', { prompt }))
      s.shows(S.BOX)
      s.send(ev('Stop'))
      await later()
      expect(s.marked(), String(prompt)).toBe(true)
    }
  })

  it('on another machine, where a prompt comes without its text, the main agent\'s refusal ends with it', async () => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('UserPromptSubmit'))
    expect(s.marked()).toBe(false)
  })

  it('a cut screen says nothing: it neither raises nor ends', async () => {
    const s = session()
    s.send(...refused())
    s.shows(S.BOX, true)
    s.send(ev('Stop'))
    await later()
    expect(s.marked()).toBe(false)
    s.shows(S.BOX)
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(S.NO_BOX, true)
    s.key()
    await drawn()
    expect(s.marked()).toBe(true)
  })

  it('a second refusal leaves a standing box', async () => {
    const s = session()
    await blockedTurn(s)
    s.send(...refused(undefined, 'c2'))
    await later()
    expect(s.marked()).toBe(true)
  })

  it('the session\'s end takes it down, and what was refused goes with the run', async () => {
    const s = session()
    await blockedTurn(s)
    closed()
    expect(kinds()).toEqual([])
    const n = s.reads()
    s.send(ev('Stop'))
    await drawn()
    expect(s.reads()).toBe(n)
  })
})

/** A session this app did not start: no event of it was heard, and its screen is read as it is taken over. */
function kept(screen: Row[]) {
  const s = session()
  openSession(SID)
  startAttentionSource(s.opts)
  s.shows(screen)
  watchKeptScreen(SID)
  return s
}

describe('beside another question', () => {
  it('in a session this app did not start, a box behind another question is back once that one is answered', async () => {
    const s = kept(S.BOX)
    await drawn()
    expect(s.marked()).toBe(true)
    s.send(ev('PreToolUse', { agent: 'agent-b', tool: 'Bash', call: 'c5' }), ev('PermissionRequest', { agent: 'agent-b', tool: 'Bash' }))
    s.shows(screens.TOOL_QUESTION)
    await drawn()
    expect(kinds()).toEqual(['approval'])
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(kinds()).toEqual(['screen'])
    expect(s.marked()).toBe(true)
    // It is forgotten as a refusal heard is: by the user's prompt.
    s.send(ev('UserPromptSubmit', { prompt: 'go on' }))
    expect(s.marked()).toBe(false)
    await later()
    const n = s.reads()
    s.send(ev('Stop'))
    await drawn()
    expect(s.reads()).toBe(n)
  })

  it('a box changes nothing while another question is open, and is raised once that one is answered', async () => {
    const s = session()
    s.send(...refused())
    s.send(ev('PreToolUse', { agent: 'agent-b', tool: 'Bash', call: 'c5' }), ev('PermissionRequest', { agent: 'agent-b', tool: 'Bash' }))
    s.shows(screens.TOOL_QUESTION)
    s.send(ev('Stop'))
    await later()
    expect(kinds()).toEqual(['approval'])
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(kinds()).toEqual(['screen'])
    expect(s.marked()).toBe(true)
  })

  it('the screen may show both: the open question stays the one kept', async () => {
    const s = session()
    s.send(...refused())
    s.shows(S.BOX)
    s.send(ev('PermissionRequest', { agent: 'agent-b', tool: 'Bash' }))
    await later()
    await drawn()
    expect(kinds()).toEqual(['approval'])
  })

  it('with nothing refused, a screen that reads as the box raises nothing after a question is answered', async () => {
    const s = session()
    s.shows(screens.TOOL_QUESTION)
    s.send(ev('PreToolUse', { tool: 'Bash', call: 'c5' }), ev('PermissionRequest', { tool: 'Bash' }))
    await later()
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(kinds()).toEqual([])
    expect(s.marked()).toBe(false)
  })

  it('a question only a notification tells of is not taken for a repeat of the box', async () => {
    const s = session()
    await blockedTurn(s)
    s.send({ sessionId: SID, event: 'Notification' as HookEvent['event'], payload: { notification_type: 'agent_needs_input' }, ts: ++clock })
    expect(kinds()).toEqual(['notice'])
    s.shows(screens.TOOL_QUESTION)
    await drawn()
    expect(s.marked()).toBe(true)
  })

  it('a question an event asks takes the box\'s place, and the box is back once it is answered', async () => {
    const s = session()
    await blockedTurn(s)
    s.send(ev('PreToolUse', { agent: 'agent-b', tool: 'Bash', call: 'c5' }), ev('PermissionRequest', { agent: 'agent-b', tool: 'Bash' }))
    expect(kinds()).toEqual(['approval'])
    s.shows(screens.TOOL_QUESTION)
    await drawn()
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(kinds()).toEqual(['screen'])
  })
})

describe('the box does not hold the prompt', () => {
  it('the prompt door refuses nothing while the box stands, and writes nothing', async () => {
    const s = session()
    await blockedTurn(s)
    const door = s.claude.runScreen as unknown as Required<PromptRefusalReader>
    const write = vi.fn()
    const typing = { leave: '', wholeWrites: false, live: () => true, write, settled: async () => {}, heldScreen: s.held }
    expect(await door.promptRefusal(SID, typing)).toBeNull()
    expect(write).not.toHaveBeenCalled()
    expect(kinds()).toEqual(['screen'])
  })
})

describe('a session this app did not start (after an update, or attached to on another machine)', () => {
  it('reads Needs you for a box it was left with, with no event of the refusal', async () => {
    const s = kept(S.BOX)
    await drawn()
    expect(s.marked()).toBe(true)
    s.shows(S.NO_BOX)
    s.key()
    await drawn()
    expect(s.marked()).toBe(false)
  })

  it('keeps what was refused where its holder\'s events came before the screen was watched', async () => {
    const s = session()
    openSession(SID)
    startAttentionSource(s.opts)
    s.send(...refused(), ev('PermissionRequest', { agent: 'agent-b', tool: 'Bash' }))
    s.shows(screens.TOOL_QUESTION)
    watchKeptScreen(SID)
    await drawn()
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(kinds()).toEqual(['screen'])
  })

  it('the user\'s new message ends it there too', async () => {
    const s = kept(S.BOX)
    await drawn()
    s.send(ev('UserPromptSubmit', { prompt: 'go on' }))
    expect(s.marked()).toBe(false)
  })

  it('and where a question it was left with was answered, the box drawn before the next reading', async () => {
    const s = kept(screens.TOOL_QUESTION)
    await drawn()
    expect(kinds()).toEqual(['screen'])
    s.shows(S.BOX)
    s.key('1')
    await drawn()
    expect(s.marked()).toBe(true)
    s.send(ev('UserPromptSubmit', { prompt: 'go on' }))
    expect(s.marked()).toBe(false)
    expect(s.changes(), 'no flicker').toEqual([true, false])
    expect(kinds()).toEqual([])
  })

  it.each([
    ['no box', S.NO_BOX], ['the words further up', S.FURTHER_UP], ['a tool\'s output', S.IN_TOOL_OUTPUT], ['a reply that says where the box is', S.REPLY_ABOUT_IT],
  ])('raises nothing with %s', async (_how, rows) => {
    const s = kept(rows)
    await drawn()
    s.key()
    await drawn()
    expect(s.marked()).toBe(false)
  })
})

describe('Claude Code\'s reading says the box', () => {
  it('on the holder\'s screen', async () => {
    const screen = new ClaudeProvider().runScreen!
    const on = (rows: Row[]) => async () => ({ cols: 100, rows: rows.length, cut: false, title: null, lines: rows })
    expect(await screen.readQuestion!(SID, on(S.BOX))).toEqual({ shows: 'none', composer: true, aboveComposer: true })
    expect(await screen.readQuestion!(SID, on(S.NO_BOX))).toEqual({ shows: 'none', composer: true })
  })

  it('on the session\'s own terminal view, as its window answers', async () => {
    const screen = new ClaudeProvider().runScreen!
    let reply: Record<string, unknown> = {}
    setClaudeMarkerSender((ask) => {
      queueMicrotask(() => resolveClaudeMarkerAnswer({ requestId: ask.requestId, ...reply }))
      return true
    })
    try {
      reply = { ok: true, aboveComposer: true }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: 'none', composer: true, aboveComposer: true })
      reply = { ok: true, aboveComposer: 'yes' }
      expect(await screen.readQuestion!(SID)).toEqual({ shows: 'none', composer: true })
    } finally { setClaudeMarkerSender(null) }
  })
})

describe('the guide', () => {
  it('says the box reads Needs you and leaves the prompt free', () => {
    const sidebar = APP_KNOWLEDGE_SECTIONS.map((section) => section.body).join('\n')
    expect(sidebar).toContain('Run anyway?')
    expect(sidebar).toMatch(/"Run anyway\?"[^.]*Needs you/)
  })
})
