// Plan 2.1.3-beta.32, lane L12, fact F13: an event from inside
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
  noteTurnEnd,
  forgetSession,
  isBackgroundContext,
  _resetBackgroundContextForTest,
} from '../../../src/main/background-context'

const MAIN = '/home/u/.claude/projects/proj/main-abc.jsonl'
const SIDE = '/home/u/.claude/projects/proj/sub-def.jsonl'
const AGENT = { agentId: 'a815a2a70edc15d2d', payload: { agent_id: 'a815a2a70edc15d2d', agent_type: 'general-purpose' } }
/** A hook event that names no agent: the main session's own, on Claude Code's hook path. */
const NONE = { payload: {} }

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

  it('the next event that names no agent is the main session\'s', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    expect(isBackgroundContext('s1', MAIN, { payload: {} })).toBe(false)
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
  })

  it('an event without agent fields keeps today\'s rules: bracket, depth and transcript', () => {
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

// The lag the first review of lane L12 found: a SubagentStart that lands after
// the main turn's Stop, or an agent's own spawn call, held back the main
// session's own events for as long as the agent ran. Once an agent's own tool
// event has shown that its Claude Code names the events its agents fire, the
// event itself says who fired it.
describe('background-context — a session whose Claude Code names its agents', () => {
  it('a started agent no longer holds back an event that names none, on the hooks path', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
  })

  it('the status path has no agent field, so it keeps the started-agent count', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN)).toBe(true)
    noteSubagentStop('s1')
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
  })

  // F13 measured `agent_id` on every event an agent fires, on one Claude Code
  // only. A Claude Code that names its agent on SubagentStart and not on the
  // agent's tool events is not ruled out, so a SubagentStart tells nothing: only
  // an agent-named event of the kind the count would otherwise hold sets the
  // mark. The same case through the
  // effort tracker, with the SubagentStart as the gateway builds it, is in
  // effort-main-session-only.test.ts.
  it('a SubagentStart alone tells nothing: the count holds an event that names no agent until an agent\'s own event names it', () => {
    noteSessionStart('s1', MAIN)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
    expect(isBackgroundContext('s1', MAIN)).toBe(true)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
    expect(isBackgroundContext('s1', MAIN)).toBe(true)
  })

  it('a started agent counts as before until it stops', () => {
    noteSessionStart('s1', MAIN)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
    noteSubagentStop('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
  })

  it('the end of an agent whose start was never counted leaves the others; one started with no id goes with any end', () => {
    noteSessionStart('s1', MAIN)
    noteSubagentStart('s1', 'a1')
    noteSubagentStart('s1', 'a1')
    noteSubagentStop('s1', 'b2')
    expect(isBackgroundContext('s1', MAIN)).toBe(true)
    noteSubagentStop('s1', 'a1')
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
    noteSubagentStart('s1')
    noteSubagentStop('s1', 'b2')
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
    noteSubagentStart('s1', 'a1')
    noteSubagentStop('s1')
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
  })

  it('a session that never named an agent keeps the started-agent count (an older Claude Code)', () => {
    noteSessionStart('s1', MAIN)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
  })

  it('is per session: another session that never named an agent is held as before', () => {
    noteSessionStart('s1', MAIN)
    noteSessionStart('s2', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    noteSubagentStart('s1')
    noteSubagentStart('s2')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
    expect(isBackgroundContext('s2', MAIN, NONE)).toBe(true)
  })

  it('falls back to the started-agent count when the session starts again', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    noteSessionStart('s1', MAIN)
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
  })

  it('falls back to the started-agent count when the session is forgotten', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    forgetSession('s1')
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
  })

  it('keeps that across the main turn\'s Stop: an agent runs on past it', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    noteTurnEnd('s1')
    noteSubagentStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
  })

  it('an open spawn call and a sidechain transcript still hold an event that names no agent', () => {
    noteSessionStart('s1', MAIN)
    expect(isBackgroundContext('s1', MAIN, AGENT)).toBe(true)
    expect(isBackgroundContext('s1', SIDE, NONE)).toBe(true)
    noteBackgroundToolStart('s1')
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
  })

  it('a spawn call fired by an agent opens no bracket on the main thread', () => {
    noteSessionStart('s1', MAIN)
    noteBackgroundToolStart('s1', AGENT)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
    expect(isBackgroundContext('s1', MAIN)).toBe(false)
  })

  it('a spawn call fired by an agent closes no bracket the main thread opened', () => {
    noteSessionStart('s1', MAIN)
    noteBackgroundToolStart('s1', NONE)
    noteBackgroundToolStop('s1', AGENT)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(true)
    noteBackgroundToolStop('s1', NONE)
    expect(isBackgroundContext('s1', MAIN, NONE)).toBe(false)
  })
})
