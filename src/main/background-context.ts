// Tracks whether a Claude session is currently executing in a BACKGROUND
// context — a Task subagent OR a dynamic-workflow agent — rather than the main
// conversation window. While background, the session's model + effort pills in
// the status strip must NOT be repainted with the background agent's values;
// the pills reflect the MAIN window only (user report 2026-07-03: pills flicker
// to the model/effort of subagents and dynamic-workflow agents).
//
// Four independent signals, any of which marks "background":
//   0. The event names its agent — the decisive one, checked first. Claude
//      Code puts `agent_id` on every hook event a sub-agent, a workflow agent
//      or a teammate fires, and never on the main session's; that event still
//      carries the MAIN session's id and transcript, and the agent's own
//      effort. A background launch (a background Agent, a Workflow) closes its
//      tool call at once and the main turn can end while the agent runs on, so
//      signals 1 and 2 have both let go by then and signal 3 cannot see it
//      (fact F13, plan 2.1.3-beta.32: the capture in
//      tests/fixtures/b32-capture/linux-x64; planning #561). Only `agent_id`
//      counts: `agent_type` is also set on the main thread of a session
//      started with `--agent`, which would then never show its own effort.
//      An event with no `agent_id` (an older Claude Code) is decided by 1-3
//      exactly as before.
//   1. Spawn-tool bracket — a subagent or a dynamic workflow is launched by a
//      BLOCKING tool call on the MAIN conversation (Task/Agent for subagents,
//      Workflow for dynamic workflows). That tool's PreToolUse fires on the main
//      transcript BEFORE the background agent runs and its PostToolUse fires
//      AFTER it finishes — both strictly ordered and always delivered to the
//      main endpoint. Bracketing on them is RACE-FREE, which the SubagentStart
//      signal below is not (see #2). This is the primary signal.
//   2. Subagent depth — CC also brackets subagent execution with SubagentStart /
//      SubagentStop hook events. Kept as a backstop, but these are fire-and-
//      forget POSTs that can land AFTER the (blocking) first subagent tool event
//      they are meant to precede, so on their own they let the agent's first
//      effort tick leak. The spawn-tool bracket closes that window.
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

const depthBySession = new Map<string, number>()
// Open spawn-tool brackets (Task/Agent/Workflow PreToolUse without its
// PostToolUse yet). A COUNT, not a flag, so nested/parallel spawns balance.
const toolDepthBySession = new Map<string, number>()
const mainTranscriptBySession = new Map<string, string>()

/** SessionStart: (re)anchor the main transcript and clear stale depth. CC
 *  re-fires SessionStart on /clear and compaction, so the anchor tracks the
 *  live main transcript rather than going stale. */
export function noteSessionStart(sessionId: string, transcriptPath?: string): void {
  if (!sessionId) return
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
  if (transcriptPath) mainTranscriptBySession.set(sessionId, transcriptPath)
}

export function noteSubagentStart(sessionId: string): void {
  if (!sessionId) return
  depthBySession.set(sessionId, (depthBySession.get(sessionId) ?? 0) + 1)
}

export function noteSubagentStop(sessionId: string): void {
  if (!sessionId) return
  const next = (depthBySession.get(sessionId) ?? 0) - 1
  if (next > 0) depthBySession.set(sessionId, next)
  else depthBySession.delete(sessionId)
}

/** A background-spawning tool call opened (Task/Agent/Workflow PreToolUse). The
 *  main window is now waiting on a background agent; keep the pills pinned until
 *  the matching PostToolUse. */
export function noteBackgroundToolStart(sessionId: string): void {
  if (!sessionId) return
  toolDepthBySession.set(sessionId, (toolDepthBySession.get(sessionId) ?? 0) + 1)
}

/** A background-spawning tool call closed (its PostToolUse). Back on the main
 *  window once the count returns to zero. */
export function noteBackgroundToolStop(sessionId: string): void {
  if (!sessionId) return
  const next = (toolDepthBySession.get(sessionId) ?? 0) - 1
  if (next > 0) toolDepthBySession.set(sessionId, next)
  else toolDepthBySession.delete(sessionId)
}

/** Turn end (Stop): clear any dangling depth so a missed SubagentStop /
 *  PostToolUse can't freeze the pills into the next turn. Keeps the transcript
 *  anchor. */
export function noteTurnEnd(sessionId: string): void {
  if (!sessionId) return
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
}

/** Session teardown: drop all state for the session. */
export function forgetSession(sessionId: string): void {
  depthBySession.delete(sessionId)
  toolDepthBySession.delete(sessionId)
  mainTranscriptBySession.delete(sessionId)
}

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

/** Signal 0: the event names the agent that fired it. Reads `agent_id` only
 *  (see the header for why not `agent_type`). Keeps no state: the next event
 *  that names no agent is judged by signals 1-3 alone. */
function firedByAgent(origin: EventOrigin | undefined): boolean {
  if (!origin) return false
  if (named(origin.agentId)) return true
  const p = origin.payload
  return !!p && typeof p === 'object' && named((p as { agent_id?: unknown }).agent_id)
}

/** True when the event was fired by an agent (`origin` names one), when this
 *  session is running a subagent/workflow agent right now (an open spawn-tool
 *  bracket or subagent depth), or when `transcriptPath` (from a statusline
 *  tick or hook event) belongs to a sidechain rather than the anchored main
 *  transcript. */
export function isBackgroundContext(sessionId: string, transcriptPath?: string, origin?: EventOrigin): boolean {
  if (!sessionId) return false
  if (firedByAgent(origin)) return true
  if ((toolDepthBySession.get(sessionId) ?? 0) > 0) return true
  if ((depthBySession.get(sessionId) ?? 0) > 0) return true
  const main = mainTranscriptBySession.get(sessionId)
  if (transcriptPath && main && transcriptPath !== main) return true
  return false
}

/** Test seam. */
export function _resetBackgroundContextForTest(): void {
  depthBySession.clear()
  toolDepthBySession.clear()
  mainTranscriptBySession.clear()
}
