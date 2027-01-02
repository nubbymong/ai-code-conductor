// What every hook event of every assistant answers for Needs you, as a record:
// the verdict of attentionForEvent, and what routeAttentionEvent leaves waiting
// and pushes, for each event on its own, after a question, and in the orders
// that matter; for Claude Code, Codex, an assistant the app has not, and a
// session with none; as the three routes deliver it (the hooks gateway here, a
// session the helper holds here, a tab through the helper on another machine,
// cut as that machine's events are cut). The record is
// tests/fixtures/event-answers-record.json. Made-up names and ids only.
//
// The REAL packages, feed entry builder, helper intake, cuts and rule run; only
// the window's push and the log are stood in.
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: () => {} }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, isDebugModeEnabled: () => false }))

import { composeProviders } from '../../../src/main/providers/compose'
import { tryGetProvider } from '../../../src/main/providers'
import { attentionForEvent, routeAttentionEvent, _resetAttentionSourceForTest, type AttentionFacts } from '../../../src/main/attention-source'
import { idleMarks, openCalls, pendingQuestions } from '../../../src/main/attention-state'
import { feedEntryOf } from '../../../src/main/hooks/hooks-gateway'
import { setGateway } from '../../../src/main/hooks'
import { beginHelperHooks, endHelperHooks, helperHookEvent, onHookEvent, startHookSignals, _resetHookSignalsForTest } from '../../../src/main/session-signals/hooks'
import { keepFields } from '../../../src/main/remote-helper/session-files'
import { CLAUDE_HOOK_KEEP } from '../../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_HOOK_KEEP, codexRemoteHookFields } from '../../../src/main/providers/codex/remote-status'
import type { ProviderId } from '../../../src/shared/providers/ids'
import type { HookEvent } from '../../../src/shared/hook-types'

composeProviders()

const RECORD = path.join(__dirname, '..', '..', 'fixtures', 'event-answers-record.json')
const recording = process.env.CCC_RECORD_EVENT_ANSWERS === '1'
const recorded = recording ? null : (JSON.parse(fs.readFileSync(RECORD, 'utf8')) as Record<string, unknown>)
const produced: Record<string, unknown> = {}

const SID = 'made-up-tab'
const CONVERSATION = '00000000-0000-4000-8000-00000000c0de'
const BASE = Date.UTC(2030, 0, 1)
let clock = BASE

const ASSISTANTS: ReadonlyArray<readonly [name: string, id: string | null]> = [
  ['Claude Code', 'claude'], ['Codex', 'codex'], ['an assistant the app has not', 'made-up'], ['no assistant', null],
]
const PLACES = ['here', 'held here', 'on a machine'] as const
type Place = typeof PLACES[number]

/** The verdict the app reads of an event: attentionForEvent, asked with what the rule knows of the assistant. */
const answers = attentionForEvent as (e: HookEvent, facts?: AttentionFacts) => boolean | null

function factsOf(id: string | null): AttentionFacts | undefined {
  return id === null ? undefined : tryGetProvider(id as ProviderId) ?? undefined
}

// ── the three routes ─────────────────────────────────────────────────────────

const taken: HookEvent[] = []

/** The entry the rule is given; null where the route delivers none (an agent's start heard after its own end). */
function entryOf(place: Place, assistant: string | null, kind: string, payload: Record<string, unknown>): HookEvent | null {
  vi.setSystemTime(clock += 100)
  if (place === 'here') return feedEntryOf(SID, kind, payload)
  taken.length = 0
  const sent = place === 'held here' ? payload
    : assistant === 'codex' ? codexRemoteHookFields(keepFields(payload, CODEX_REMOTE_HOOK_KEEP))
      : keepFields(payload, CLAUDE_HOOK_KEEP)
  helperHookEvent(SID, { kind, payload: sent }, { remote: place === 'on a machine' })
  return taken[0] ?? null
}

// ── the events ───────────────────────────────────────────────────────────────

interface Said {
  agent?: string
  turn?: string
  tool?: string
  call?: string
  input?: Record<string, unknown>
  type?: unknown
  prompt?: string
  tasks?: Array<Record<string, unknown>>
}
type Sent = readonly [kind: string, said?: Said]

function payloadOf(kind: string, said: Said): Record<string, unknown> {
  return {
    hook_event_name: kind,
    session_id: CONVERSATION,
    transcript_path: '/made-up/transcripts/c.jsonl',
    cwd: '/made-up/project',
    ...(said.agent ? { agent_id: said.agent, agent_type: 'general' } : {}),
    ...(said.turn ? { turn_id: said.turn } : {}),
    ...(said.tool ? { tool_name: said.tool } : {}),
    ...(said.call ? { tool_use_id: said.call } : {}),
    ...(said.input ? { tool_input: said.input } : {}),
    ...(said.type !== undefined ? { notification_type: said.type, message: 'made up' } : {}),
    ...(said.prompt !== undefined ? { prompt: said.prompt } : {}),
    ...(said.tasks ? { background_tasks: said.tasks } : {}),
  }
}

const KINDS = [
  'PreToolUse', 'PostToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit', 'PreCompact', 'SubagentStart', 'SubagentStop', 'StopFailure',
  'PermissionRequest', 'FileChanged', 'PostToolUseFailure', 'Elicitation', 'ElicitationResult', 'Interrupt', 'PermissionDenied',
  'SessionEnd', 'PostCompact', 'MadeUpEvent',
]
const NOTIFICATION_TYPES: ReadonlyArray<unknown> = [
  'permission_prompt', 'idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
  'auth_success', 'agent_completed', 'elicitation_complete', 'elicitation_response', 'made_up_type', 42, undefined,
]
const CMD = { command: 'made-up build', description: 'why' }
const CASES: ReadonlyArray<readonly [name: string, kind: string, said: Said]> = [
  ...KINDS.map((kind) => [kind, kind, { turn: 't-1', tool: 'Bash', call: 'c1', input: CMD }] as const),
  ...NOTIFICATION_TYPES.map((type) => [`Notification ${String(type)}`, 'Notification', { turn: 't-1', ...(type === undefined ? {} : { type }) }] as const),
]

const ask = (call: string, agent?: string, tool = 'Bash', turn = 't-1'): Sent[] => [
  ['PreToolUse', { agent, turn, tool, call, input: CMD }],
  ['PermissionRequest', { agent, turn, tool, input: CMD }],
]
const AT_WORK = [{ id: 'w1', type: 'workflow' }]
const SHELL_ONLY = [{ id: 's1', type: 'shell' }]

const ORDERS: ReadonlyArray<readonly [name: string, events: readonly Sent[]]> = [
  ['a question, then its answer', [...ask('c1'), ['PostToolUse', { turn: 't-1', tool: 'Bash', call: 'c1', input: CMD }], ['Stop', { turn: 't-1', tasks: [] }]]],
  ['a question, then its refusal', [...ask('c1'), ['PermissionDenied', { turn: 't-1', tool: 'Bash', call: 'c1' }], ['Stop', { turn: 't-1' }]]],
  ['the request before its call', [['PermissionRequest', { turn: 't-1', tool: 'Bash', input: CMD }], ['PreToolUse', { turn: 't-1', tool: 'Bash', call: 'c1', input: CMD }], ['PostToolUse', { turn: 't-1', tool: 'Bash', call: 'c1' }]]],
  ['a tool that asks', [['PreToolUse', { turn: 't-1', tool: 'request_user_input', call: 'q1' }], ['PostToolUse', { turn: 't-1', tool: 'request_user_input', call: 'q1' }], ['Stop', { turn: 't-1' }]]],
  ['a question of an MCP server', [['PreToolUse', { turn: 't-1', tool: 'mcp__made__ask', call: 'm1' }], ['Elicitation', { turn: 't-1' }], ['Notification', { type: 'elicitation_dialog' }], ['ElicitationResult', { turn: 't-1' }], ['PostToolUse', { turn: 't-1', tool: 'mcp__made__ask', call: 'm1' }]]],
  ['a sub-agent\'s question', [['PreToolUse', { turn: 't-1', tool: 'Bash', call: 'c1', input: CMD }], ...ask('r1', 'a1'), ['PostToolUse', { turn: 't-1', tool: 'Bash', call: 'c1' }], ['PostToolUse', { agent: 'a2', turn: 't-1', tool: 'Read', call: 'r9' }], ['SubagentStop', { agent: 'a1' }], ['Stop', { turn: 't-1', tasks: [] }]]],
  ['a turn that ends with agents at work', [...ask('r1', 'a1'), ['Stop', { turn: 't-1', tasks: AT_WORK }], ['SubagentStop', { agent: 'a1', tasks: AT_WORK }], ['Stop', { turn: 't-1', tasks: [] }]]],
  ['a turn that ends with shells only', [...ask('c1'), ['Stop', { turn: 't-1', tasks: SHELL_ONLY }]]],
  ['a notice while a turn\'s agents are at work', [['Notification', { type: 'permission_prompt' }], ['Stop', { turn: 't-1', tasks: AT_WORK }], ['Stop', { turn: 't-1' }]]],
  ['an interrupt', [...ask('c1'), ...ask('r1', 'a1'), ['Interrupt', { agent: 'a1', turn: 't-1' }], ['Interrupt', { turn: 't-1' }]]],
  ['a prompt of the user\'s', [...ask('c1'), ...ask('r1', 'a1'), ['UserPromptSubmit', { turn: 't-2', prompt: 'go on' }]]],
  ['a prompt the assistant makes itself', [...ask('c1'), ...ask('r1', 'a1'), ['UserPromptSubmit', { turn: 't-1', prompt: '<task-notification>made up</task-notification>' }]]],
  ['a newer turn', [...ask('c1'), ['PreToolUse', { turn: 't-2', tool: 'Read', call: 'c2' }]]],
  ['a waiting prompt after a turn', [['Stop', { turn: 't-1' }], ['Notification', { type: 'idle_prompt' }], ['UserPromptSubmit', { turn: 't-2', prompt: 'go on' }], ['StopFailure', { turn: 't-2' }]]],
  ['a waiting prompt beside a question', [...ask('c1'), ['Notification', { type: 'idle_prompt' }], ['Notification', { type: 'permission_prompt' }], ['Notification', { type: 'auth_success' }]]],
]

// ── one run of the rule ──────────────────────────────────────────────────────

function question(q: NonNullable<ReturnType<typeof pendingQuestions.get>>[number]): string {
  return [
    q.kind, q.agent ?? '', q.turn ?? '', q.tool ?? '', q.callId ?? '', q.among ? [...q.among].sort().join('+') : '',
    q.awaitingOwnPre === undefined ? '' : String(q.awaitingOwnPre), q.input ? 'input' : '', q.joinUntil === undefined ? '' : String(q.joinUntil - BASE - (clock - BASE)),
    q.shown ? 'shown' : '', q.aboveComposer ? 'box' : '',
  ].join(',').replace(/,+$/, '')
}

function run(assistant: string | null, place: Place, events: readonly Sent[], from = 0): string[] {
  _resetAttentionSourceForTest()
  clock = BASE
  vi.setSystemTime(clock)
  endHelperHooks(SID)
  beginHelperHooks(SID)
  let pushed: string[] = []
  let timer: { cb: () => void; ms: number; cleared: boolean } | null = null
  const opts = {
    assistantOf: (id: string) => (id === SID ? factsOf(assistant) : undefined),
    push: (_s: string, on: boolean, asks?: boolean) => { pushed.push(on ? (asks ? 'question' : 'on') : 'off') },
    setTimer: (cb: () => void, ms: number) => { timer = { cb, ms, cleared: false }; return timer as unknown as ReturnType<typeof setTimeout> },
    clearTimer: (h: ReturnType<typeof setTimeout>) => { (h as unknown as { cleared: boolean }).cleared = true },
  }
  const rows: string[] = []
  events.forEach(([kind, said], at) => {
    const e = entryOf(place, assistant, kind, payloadOf(kind, said ?? {}))
    if (!e) { rows.push('not delivered'); return }
    const answer = answers(e, factsOf(assistant))
    pushed = []
    routeAttentionEvent(e, opts)
    if (at < from) return
    const waits = (pendingQuestions.get(SID) ?? []).map(question)
    const calls = (openCalls.get(SID) ?? []).map((c) => [c.agent ?? '', c.tool ?? '', c.callId ?? '', c.input ? 'input' : ''].join(',').replace(/,+$/, ''))
    const mark = idleMarks.has(SID) && timer ? String((timer as { ms: number }).ms) : '-'
    rows.push(`${String(answer)} [${pushed.join(' ')}] waits=${waits.join(' / ')} calls=${calls.join(' / ')} mark=${mark}`)
  })
  // The finished turn's mark, should it run out.
  const left = timer as { cb: () => void; cleared: boolean } | null
  if (left && !left.cleared && idleMarks.has(SID)) {
    pushed = []
    left.cb()
    rows.push(`the mark runs out [${pushed.join(' ')}]`)
  } else rows.push('no mark left')
  return rows
}

/** Every row of one assistant on one route. */
function rowsOf(assistant: string | null, place: Place): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, kind, said] of CASES) {
    out[`alone: ${name}`] = run(assistant, place, [[kind, said]]).join(' ; ')
    out[`after a question: ${name}`] = run(assistant, place, [...ask('c1'), [kind, said]], 2).join(' ; ')
    out[`after a sub-agent's question, from it: ${name}`] = run(assistant, place, [...ask('r1', 'a1'), [kind, { ...said, agent: 'a1' }]], 2).join(' ; ')
  }
  for (const [name, events] of ORDERS) run(assistant, place, events).forEach((row, at) => { out[`${name} #${at + 1}`] = row })
  return out
}

describe('what every hook event answers, and what the rule does with it: as recorded', () => {
  /** The first block, which the others are written against. */
  let first: Record<string, string> | null = null

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    _resetHookSignalsForTest()
    setGateway({
      registerSession: () => 'made-up-token', unregisterSession: () => {}, hasSecret: () => true, setSessionEndedSink: () => {},
      status: () => ({ enabled: true, listening: true, port: 19334 }),
      start: async () => ({ enabled: true, listening: true, port: 19334 }), stop: async () => {}, subscribe: () => () => {},
    })
    startHookSignals()
    onHookEvent((e) => { taken.push(e) })
  })
  afterAll(() => {
    vi.useRealTimers()
    _resetAttentionSourceForTest()
    _resetHookSignalsForTest()
    if (recording) fs.writeFileSync(RECORD, JSON.stringify(produced, null, 1) + '\n')
  })

  for (const [name, id] of ASSISTANTS) {
    for (const place of PLACES) {
      it(`${name}, ${place}`, () => {
        const rows = rowsOf(id, place)
        const key = `${name}, ${place}`
        // Written against the first block: only the rows that differ from it.
        const block = first === null ? rows : Object.fromEntries(Object.entries(rows).filter(([row, said]) => first![row] !== said))
        if (first === null) first = rows
        else expect(Object.keys(rows)).toEqual(Object.keys(first))
        produced[key] = block
        if (!recording) expect(block).toEqual(recorded![key])
      })
    }
  }
})
