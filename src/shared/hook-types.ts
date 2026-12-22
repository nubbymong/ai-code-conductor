// Shared types for the HTTP Hooks Gateway. Imported by both main and
// renderer, so this file must stay free of Node- or DOM-specific imports.

export const HOOK_EVENT_KINDS = [
  'PreToolUse', 'PostToolUse', 'Notification', 'SessionStart', 'Stop',
  'UserPromptSubmit',
  'PreCompact', 'SubagentStart', 'SubagentStop', 'StopFailure',
  'PermissionRequest', 'FileChanged',
  // #861: what shows a question was asked, answered or called off.
  'PostToolUseFailure', 'Elicitation', 'ElicitationResult', 'Interrupt', 'PermissionDenied',
] as const
export type HookEventKind = typeof HOOK_EVENT_KINDS[number]

export interface HookEvent {
  sessionId: string
  event: HookEventKind | string
  toolName?: string
  /** Claude Code's `agent_id`, lifted from the payload before redaction: set
   *  on every event a subagent or a workflow agent fires, never on the main
   *  agent's. */
  agentId?: string
  summary?: string
  payload: Record<string, unknown>
  ts: number
}

/**
 * What the window is told of a hook event: the session, the event's name, the
 * agent that fired it (set on a subagent's or a workflow agent's, never on the
 * main agent's) and when. Nothing else leaves main for the window: the tool
 * name, the summary and the payload stay with the parts of main that act on
 * an event, which get it whole (HookEvent). The window's readers want these
 * four and no more: the canvas page's "any turn event yet" line and the image
 * paste hint that goes when the prompt is sent.
 */
export interface HookEventSignal {
  sessionId: string
  event: string
  agentId?: string
  ts: number
}

/** The window's view of one hook event (HookEventSignal), about 100 bytes
 *  whatever the size of the event. */
export function hookEventSignal(e: HookEvent): HookEventSignal {
  return {
    sessionId: e.sessionId,
    event: e.event,
    ...(typeof e.agentId === 'string' && e.agentId !== '' ? { agentId: e.agentId } : {}),
    ts: e.ts,
  }
}

export interface HooksGatewayStatus {
  enabled: boolean
  listening: boolean
  port: number | null
  error?: string
}

export interface HooksToggleRequest {
  enabled: boolean
}

/** hooks:heard: has this session sent any hook event in its run? */
export interface HooksHeardRequest {
  sessionId: string
}
