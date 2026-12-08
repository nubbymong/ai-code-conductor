// Plan 2.1.3-beta.32, lane L12 (planning #561), fact F13: an event from inside
// a sub-agent or a workflow agent carries `agent_id` beside the MAIN session's
// id and transcript (tests/fixtures/b32-capture/linux-x64/f13-hooks.txt).
// background-context.ts reads it first (signal 0). The rules it had before
// are pinned in tests/unit/background-context.test.ts; the full replay of the
// capture through both paths is tests/unit/main/effort-main-session-only.test.ts.
import { describe, it, expect, beforeEach } from 'vitest'
import {
  noteSessionStart,
  noteSubagentStart,
  noteSubagentStop,
  noteBackgroundToolStart,
  noteBackgroundToolStop,
  isBackgroundContext,
  _resetBackgroundContextForTest,
} from '../../../src/main/background-context'

const MAIN = '/home/u/.claude/projects/proj/main-abc.jsonl'
const SIDE = '/home/u/.claude/projects/proj/sub-def.jsonl'
const AGENT = { agentId: 'a815a2a70edc15d2d', payload: { agent_id: 'a815a2a70edc15d2d', agent_type: 'general-purpose' } }

beforeEach(() => _resetBackgroundContextForTest())

describe('background-context — the event names its agent (agent_id)', () => {
  it('an agent\'s event is background with no bracket, no depth and the main transcript', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
  })

  it('either carrier counts: the lifted agentId, or the payload\'s own agent_id', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, { agentId: 'a1', payload: {} })).toBe(true)
    expect(isBackgroundContext('s1', MAIN, { payload: { agent_id: 'a1' } })).toBe(true)
  })

  it('agent_type alone is not an agent: a main thread started with --agent carries it', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, { payload: { agent_type: 'reviewer' } })).toBe(false)
  })

  it('an empty or non-string agent_id names no agent', () => {
    noteSessionStart('s1', MAIN)
    for (const v of ['', 0, 1, null, true, {}, ['a1']]) {
      expect(isBackgroundContext('s1', MAIN, { agentId: v, payload: { agent_id: v } })).toBe(false)
    }
    expect(isBackgroundContext('s1', MAIN, { payload: 'agent_id' })).toBe(false)
    expect(isBackgroundContext('s1', MAIN, { payload: null })).toBe(false)
  })

  it('keeps no state: the next event that names no agent is the main session\'s', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    expect(isBackgroundContext('s1', MAIN, { payload: {} })).toBe(false)
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
  })

  it('an event without agent fields keeps today\'s rules: bracket, depth and transcript', () => {
    const NONE = { payload: {} }
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
    noteBackgroundToolStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
    noteBackgroundToolStop('s1')
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
    noteSubagentStop('s1')
    expect(isBackgroundContext('s1', SIDE, NONE)).toBe(true)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
  })

  it('a session with no id is never background, agent or not', () => {
    expect(isBackgroundContext('', MAIN, AGENT)).toBe(false)
  })
})
