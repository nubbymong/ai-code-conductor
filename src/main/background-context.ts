// Tracks whether a Claude session is currently executing in a BACKGROUND
// context — a Task subagent OR a dynamic-workflow agent — rather than the main
// conversation window. While background, the session's model + effort pills in
// the status strip must NOT be repainted with the background agent's values;
// the pills reflect the MAIN window only (user report 2026-07-03: pills flicker
// to the model/effort of subagents and dynamic-workflow agents).
//
// Four independent signals, any of which marks "background":
//   0. The event names its agent — the decisive one, checked first. Claude
//      Code puts `agent_id` on every hook event a sub-agent or a workflow agent
//      fires (fact F13 measured a background Agent and a Workflow), and never
//      on the main session's; that event still carries the MAIN session's id
//      and transcript, and the agent's own effort. A background launch (a
//      background Agent, a Workflow) closes its tool call at once and the main
//      turn can end while the agent runs on, so signals 1 and 2 have both let
//      go by then and signal 3 cannot see it (plan 2.1.3-beta.32: the capture
//      in tests/fixtures/b32-capture/linux-x64). Only
//      `agent_id` counts: `agent_type` is also set on the main thread of a
//      session started with `--agent`, which would then never show its own
//      effort. An event with no `agent_id` (an older Claude Code) is decided
//      by 1-3 exactly as before, until an agent's own event has named its agent
//      in that session (next paragraph).
//      Once an agent's own tool event has shown an `agent_id`, the session's
//      Claude Code names the events its agents fire, and on the hooks path (an
//      event that carries its fields) that settles two things the old rules
//      got wrong while an agent runs on past the main turn: an event that
//      names no agent is the main session's own, so the started-agent count
//      (2) no longer holds it back (a SubagentStart written after the main Stop
//      held every later main event until the agent stopped, minutes in the
//      capture); and an agent's own spawn call opens and closes no bracket (1),
//      since the main thread is not waiting on it and its closing call could
//      close the main thread's own. The mark that says so comes from such an
//      event only (the kind the count would otherwise hold), never from a
//      SubagentStart: F13 shows `agent_id` on every event an agent fires, on
//      one Claude Code, and not that a SubagentStart naming its agent means
//      the agent's tool events name it too. Until one has, the count holds the
//      main session's events as before (36 ms after the start in F13). The
//      status line input has no agent field, so that path keeps the
//      started-agent count.
//   1. Spawn-tool bracket — a subagent or a dynamic workflow is launched by a
//      tool call on the MAIN conversation (Task/Agent for subagents, Workflow
//      for dynamic workflows). That tool's PreToolUse fires on the main
//      transcript BEFORE the background agent runs, and always reaches the main
//      endpoint. For a foreground launch the call blocks: its PostToolUse fires
//      AFTER the agent finishes, whose own effort it can carry (#285), so the
//      bracket holds the pills pinned from one to the other. A background launch
//      closes the call at once (tool_response.status async_launched, F13), so
//      there the bracket ends while the agent runs on and signal 0 covers the
//      rest. Bracketing on the call is RACE-FREE, which the SubagentStart signal
//      below is not (see #2). It is the primary signal for a Claude Code that
//      sends no `agent_id`.
//   2. Subagent depth — CC also brackets subagent execution with SubagentStart /
//      SubagentStop hook events. Kept as a backstop, but a start can land AFTER
//      the (blocking) first subagent tool event it is meant to precede (the
//      helper's hook of it runs in the background), so on their own they let the
//      agent's first effort tick leak. The spawn-tool bracket closes that window.
//   3. Transcript mismatch — CC gives the main conversation a stable
//      transcript_path (captured from the SessionStart hook); a subagent or a
//      workflow agent runs against its own sidechain transcript. A statusline
//      tick or hook event whose transcript differs from the anchored main one
//      is a background context. Catches a dynamic-workflow agent that runs on a
//      sidechain even if no bracket fired.
//
// Fail-open: with none of the signals present (older CC, hooks disabled, or a
// background agent genuinely indistinguishable from the main thread) nothing is
// gated and behaviour is identical to before this module existed.
//
// What a tab holds here is let go of at the release table's backgroundContext
// row (S2.9): each store says so where it first takes the tab (hold), and the
// row's walk calls forgetSession at every cleanup walk of a tab that holds it.

import type { HookEvent } from '../shared/hook-types'
import { hold } from './sessions/release-table'

// The sub-agents started and not ended, by id; '' for one whose start named none.
const depthBySession = new Map<string, string[]>()
// Open spawn-tool brackets (Task/Agent/Workflow PreToolUse without its
// PostToolUse yet). A COUNT, not a flag, so nested/parallel spawns balance.
const toolDepthBySession = new Map<string, number>()
const mainTranscriptBySession = new Map<string, string>()
// Sessions where an agent's own tool event (not its SubagentStart) has shown an
// `agent_id` (signal 0): their Claude Code names the events its agents fire.
const namesAgentsBySession = new Set<string>()
// The agents and workflows at work (#849), for the minute line alone: not the
// depths above, which answer whose effort level is shown and go to 0 at each
// turn's end while a background agent runs on.
const workBySession = new Map<string, { agents: string[]; workflows: number }>()
/** Names an agent whose events give no id. */
let unnamed = 0

/** Who fired an event, as far as it says: a hook event (HookEvent) as the
 *  gateway builds it on both transports, which lifts Claude Code's top-level
 *  `agent_id` as `agentId` before the payload is redacted and bounded; the
 *  payload's own `agent_id` is read too. A status line input carries neither
 *  (fact F13), so the status path passes nothing here. */
export interface EventOrigin {
  agentId?: unknown
  payload?: unknown
}

const named = (v: unknown): boolean => typeof v === 'string' && v !== ''

/** The event names the agent that fired it. Reads `agent_id` only (see the
 *  header for why not `agent_type`). Keeps no state; `readOrigin` is the one
 *  that records. */
function firedByAgent(origin: EventOrigin | undefined): boolean {
  if (!origin) return false
  if (named(origin.agentId)) return true
  const p = origin.payload
  return !!p && typeof p === 'object' && named((p as { agent_id?: unknown }).agent_id)
}

/** Reads the origin of an event the started-agent count would otherwise hold
 *  (an agent's tool event, or its spawn call): one that names an agent shows
 *  that this session's Claude Code names the events its agents fire. Not for a
 *  SubagentStart, which shows nothing of the kind (see the header). Returns
 *  whether the event was fired by an agent. */
function readOrigin(sessionId: string, origin: EventOrigin | undefined): boolean {
  if (!firedByAgent(origin)) return false
  namesAgentsBySession.add(sessionId)
  hold(sessionId, 'backgroundContext', forgetSession)
  return true
}

/** SessionStart: (re)anchor the main transcript and clear stale depth. CC
 *  re-fires SessionStart on /clear and compaction, so the anchor tracks the
 *  live main transcript rather than going stale. It also forgets that the
 *  session's Claude Code named its agents, so a restarted tab on an older
 *  Claude Code goes back to the started-agent count until an agent's own event
 *  names it. */
export function noteSessionStart(sessionId: string, transcriptPath?: string): void {
  if (!sessionId) return
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
  namesAgentsBySession.delete(sessionId)
  if (transcriptPath) {
    mainTranscriptBySession.set(sessionId, transcriptPath)
    hold(sessionId, 'backgroundContext', forgetSession)
  }
}

/** A subagent / workflow agent started (SubagentStart). Its id is only for its
 *  end to find it: a SubagentStart that names its agent does not set the
 *  session's mark (see the header). */
export function noteSubagentStart(sessionId: string, agentId?: string): void {
  if (!sessionId) return
  const started = depthBySession.get(sessionId) ?? []
  if (!agentId || !started.includes(agentId)) started.push(agentId ?? '')
  depthBySession.set(sessionId, started)
  hold(sessionId, 'backgroundContext', forgetSession)
}

/** Its end (SubagentStop). An agent whose start was never counted takes no
 *  other named agent away. */
export function noteSubagentStop(sessionId: string, agentId?: string): void {
  const started = depthBySession.get(sessionId)
  if (!started) return
  let i = agentId ? started.indexOf(agentId) : started.length - 1
  if (i < 0) i = started.indexOf('')
  if (i < 0) return
  started.splice(i, 1)
  if (started.length === 0) depthBySession.delete(sessionId)
}

/** A background-spawning tool call opened (Task/Agent/Workflow PreToolUse). The
 *  main window is now waiting on a background agent; keep the pills pinned until
 *  the matching PostToolUse. A call an AGENT made (`origin` names one) is not
 *  the main window's: nothing opens. */
export function noteBackgroundToolStart(sessionId: string, origin?: EventOrigin): void {
  if (!sessionId) return
  if (readOrigin(sessionId, origin)) return
  toolDepthBySession.set(sessionId, (toolDepthBySession.get(sessionId) ?? 0) + 1)
  hold(sessionId, 'backgroundContext', forgetSession)
}

/** A background-spawning tool call closed (its PostToolUse). Back on the main
 *  window once the count returns to zero. A call an agent made opened nothing,
 *  so it closes nothing. */
export function noteBackgroundToolStop(sessionId: string, origin?: EventOrigin): void {
  if (!sessionId) return
  if (readOrigin(sessionId, origin)) return
  const next = (toolDepthBySession.get(sessionId) ?? 0) - 1
  if (next > 0) toolDepthBySession.set(sessionId, next)
  else toolDepthBySession.delete(sessionId)
}

/** Turn end (Stop): clear any dangling depth so a missed SubagentStop /
 *  PostToolUse can't freeze the pills into the next turn. Keeps the transcript
 *  anchor, and keeps that the session's agents name their events (an agent can
 *  outlive the turn). */
export function noteTurnEnd(sessionId: string): void {
  if (!sessionId) return
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
}

function workOf(sessionId: string): { agents: string[]; workflows: number } {
  let at = workBySession.get(sessionId)
  if (!at) {
    workBySession.set(sessionId, at = { agents: [], workflows: 0 })
    hold(sessionId, 'backgroundContext', forgetSession)
  }
  return at
}

/** Keeps the count of agents and workflows at work from a hook event, from any assistant and either machine. An
 *  agent counts from its SubagentStart to its SubagentStop; a workflow from the end of the call that started it.
 *  A turn's end and an agent's stop carry the list of what still runs, and the list is the truth: its workflows
 *  are the workflows; at a turn's end with none in it, its sub-agents are the agents (by id where it gives one,
 *  else as many as it has, the newest kept), so a stop that never came is put right; with a workflow in it, the
 *  agents stay, as a workflow's own agents are not listed. A turn's end with no list (an older version) clears
 *  both, as does a SessionStart, but for one from a compaction: the work goes on through it. An assistant that
 *  sends none of these counts nothing. */
export function noteWorkEvent(e: HookEvent): void {
  const sessionId = e.sessionId
  if (!sessionId) return
  const p = (e.payload ?? {}) as { source?: unknown; agent_id?: unknown; background_tasks?: unknown }
  const agent = e.agentId ?? (named(p.agent_id) ? (p.agent_id as string) : undefined)
  if (e.event === 'SessionStart') { if (p.source !== 'compact') workBySession.delete(sessionId); return }
  if (e.event === 'SubagentStart') {
    const at = workOf(sessionId)
    const id = agent ?? `?${++unnamed}`
    if (!at.agents.includes(id)) at.agents.push(id)
    return
  }
  if (e.event === 'PostToolUse' && e.toolName === 'Workflow') { workOf(sessionId).workflows++; return }
  if (e.event !== 'SubagentStop' && e.event !== 'Stop') return
  const before = workBySession.get(sessionId)
  if (e.event === 'SubagentStop' && before) {
    const i = agent ? before.agents.indexOf(agent) : before.agents.length - 1
    if (i >= 0) before.agents.splice(i, 1)
  }
  if (!Array.isArray(p.background_tasks)) { if (e.event === 'Stop') workBySession.delete(sessionId); return }
  const listed = p.background_tasks as Array<{ id?: unknown; type?: unknown } | null>
  const workflows = listed.filter((t) => t?.type === 'workflow').length
  const subagents = listed.filter((t) => t?.type === 'subagent')
  const at = before ?? (workflows > 0 || (e.event === 'Stop' && subagents.length > 0) ? workOf(sessionId) : undefined)
  if (!at) return
  at.workflows = workflows
  if (e.event !== 'Stop' || workflows > 0) return
  const ids = subagents.map((t) => (named(t!.id) ? (t!.id as string) : null))
  if (ids.every((id): id is string => id !== null)) at.agents = ids
  else {
    at.agents = at.agents.slice(-subagents.length)
    while (at.agents.length < subagents.length) at.agents.push(`?${++unnamed}`)
  }
}

/** The agents and workflows at work in these sessions together. */
export function workAtWork(sessionIds: readonly string[]): { agents: number; workflows: number } {
  let agents = 0
  let workflows = 0
  for (const id of sessionIds) {
    const at = workBySession.get(id)
    agents += at?.agents.length ?? 0
    workflows += at?.workflows ?? 0
  }
  return { agents, workflows }
}

/** Session teardown: drop all state for the session (the backgroundContext row's release). */
export function forgetSession(sessionId: string): void {
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
  mainTranscriptBySession.delete(sessionId)
  namesAgentsBySession.delete(sessionId)
  workBySession.delete(sessionId)
}

/** True when the event was fired by an agent (`origin` names one), when this
 *  session is running a subagent/workflow agent right now (an open spawn-tool
 *  bracket or subagent depth), or when `transcriptPath` (from a statusline
 *  tick or hook event) belongs to a sidechain rather than the anchored main
 *  transcript.
 *
 *  `origin` is given on the hooks path only. There, once an agent's own tool
 *  event (or its spawn call) has named its agent in this session (never a
 *  SubagentStart), an event that names none is the main session's own, so the
 *  started-agent count does not hold it back; the open bracket and the
 *  transcript still do. The status path passes no `origin`: its input has no
 *  agent field, so it keeps all three. */
export function isBackgroundContext(sessionId: string, transcriptPath?: string, origin?: EventOrigin): boolean {
  if (!sessionId) return false
  if (readOrigin(sessionId, origin)) return true
  if ((toolDepthBySession.get(sessionId) ?? 0) > 0) return true
  const eventsNameTheirAgent = !!origin && namesAgentsBySession.has(sessionId)
  if (!eventsNameTheirAgent && depthBySession.has(sessionId)) return true
  const main = mainTranscriptBySession.get(sessionId)
  if (transcriptPath && main && transcriptPath !== main) return true
  return false
}

/** Test seam. */
export function _resetBackgroundContextForTest(): void {
  depthBySession.clear()
  toolDepthBySession.clear()
  mainTranscriptBySession.clear()
  namesAgentsBySession.clear()
  workBySession.clear()
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-session stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function backgroundStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return {
    depthBySession: depthBySession.has(sessionId), toolDepthBySession: toolDepthBySession.has(sessionId),
    mainTranscriptBySession: mainTranscriptBySession.has(sessionId), namesAgentsBySession: namesAgentsBySession.has(sessionId),
    workBySession: workBySession.has(sessionId),
  }
}
