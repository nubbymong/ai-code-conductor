// tests/unit/main/running-reading.test.ts
//
// 2.1.3-beta.44 (UNI44 PR 3): main's one reading of what a turn's end or a sub-agent's end says is still running
// (shared/hook-types.ts runningReadingOf), where an event is taken in (hooks-gateway.ts feedEntryOf):
//  - read from the whole payload: a list too large for the bounded one is still counted;
//  - the captured list of the real program (tests/fixtures/b32-capture) by kind;
//  - whether one listed may ask a question, which the Needs you rule reads (attention-source.ts).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { feedEntryOf } from '../../../src/main/hooks/hooks-gateway'
import { hookEventSignal, runningReadingOf, TASKS_MAY_BE_CUT } from '../../../src/shared/hook-types'
import { KEEP_LIST_MAX } from '../../../src/main/remote-helper/session-files'

const captured = readFileSync(resolve(__dirname, '../../fixtures/b32-capture/linux-x64/f13-hooks.txt'), 'utf8')
  .split('\n')
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l.slice(l.indexOf('{'))) as Record<string, unknown>)

describe('the captured events of the real program', () => {
  const read = captured
    .map((p) => ({ event: String(p.hook_event_name), running: runningReadingOf(String(p.hook_event_name), p, p.agent_id as string | undefined) }))
    .filter((r) => r.running !== undefined)

  it('a turn\'s end lists the agent or the workflow it left running, a sub-agent\'s own end leaves itself out', () => {
    expect(read.map((r) => [r.event, r.running!.agents, r.running!.shells, r.running!.watchers])).toEqual([
      ['SessionStart', 0, 0, 0],
      ['Stop', 1, 0, 0],
      ['SubagentStop', 0, 0, 0],
      ['Stop', 0, 0, 0],
      ['Stop', 1, 0, 0],
      ['SubagentStop', 1, 0, 0],
      ['Stop', 0, 0, 0],
    ])
  })
})

describe('the entry built where an event is taken in', () => {
  const tasks = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, type: 'shell', status: 'running', description: 'build', command: 'x'.repeat(4000) }))

  it('counts a list the bounded payload cannot hold, and tells the window the counts alone', () => {
    const entry = feedEntryOf('tab', 'Stop', { hook_event_name: 'Stop', background_tasks: tasks })
    expect(entry.payload.background_tasks).toBeUndefined()
    expect(entry.running).toEqual({ agents: 0, shells: 6, watchers: 0, asks: false })
    expect(hookEventSignal(entry)).toEqual({ sessionId: 'tab', event: 'Stop', ts: entry.ts, running: { agents: 0, shells: 6, watchers: 0 } })
  })

  it('says nothing for an event that lists nothing', () => {
    expect(feedEntryOf('tab', 'PreToolUse', { hook_event_name: 'PreToolUse' }).running).toBeUndefined()
    expect(feedEntryOf('tab', 'Stop', { hook_event_name: 'Stop' }).running).toBeUndefined()
  })
})

describe('whose an agent\'s event is', () => {
  const signal = (p: Record<string, unknown>) => hookEventSignal(feedEntryOf('tab', String(p.hook_event_name), p))

  it('the window is told that an agent is a workflow\'s, as a flag, and never its kind', () => {
    const started = captured.filter((p) => p.hook_event_name === 'SubagentStart').map(signal)
    expect(started.map((s) => s.workflowAgent)).toEqual([undefined, true])
    expect(JSON.stringify(started)).not.toMatch(/general-purpose|workflow-subagent/)
  })

  it('the main thread\'s own agent_type, with no agent id, says nothing', () => {
    expect(signal({ hook_event_name: 'PreToolUse', agent_type: 'workflow-subagent' })).not.toHaveProperty('workflowAgent')
  })
})

describe('whether one listed may ask a question', () => {
  const asks = (types: string[]) => runningReadingOf('Stop', { background_tasks: types.map((type) => ({ type })) })!.asks

  it('an agent, a workflow or a kind not known may; a shell, a watcher, a cloud session and an MCP task ask nobody', () => {
    expect([['subagent'], ['workflow'], ['something new'], ['shell', 'subagent']].map(asks)).toEqual([true, true, true, true])
    expect([[], ['shell'], ['monitor'], ['cloud session'], ['MCP task']].map(asks)).toEqual([false, false, false, false, false])
  })

  it('a list that may have been cut cannot say there is none', () => {
    expect(TASKS_MAY_BE_CUT).toBe(KEEP_LIST_MAX)
    expect(asks(Array(TASKS_MAY_BE_CUT).fill('shell'))).toBeUndefined()
    expect(asks(Array(TASKS_MAY_BE_CUT - 1).fill('shell'))).toBe(false)
  })
})
