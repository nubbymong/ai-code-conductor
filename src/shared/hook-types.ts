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
  /** What the event says is still running (runningReadingOf), read from the
   *  whole payload before it is bounded. */
  running?: RunningReading
  ts: number
}

/** What a session is running, as counts by kind: background agents (with
 *  every kind of work not named here), shells and watchers. */
export interface RunningCount {
  agents: number
  shells: number
  watchers: number
  /** How many more an assistant's screen counts, of no kind the app knows. */
  tasks?: number
  /** How many of `agents` are workflows; only an event's list says it. */
  workflows?: number
  /** The count is the screen's own total: everything that runs, a workflow as one, and not cut at what another machine's
   *  events list. Never set by an event. */
  whole?: true
}

/** What an assistant's screen says runs (2.1.3-beta.44): by kind, null where it says nothing of that kind (never 0
 *  there), and `total`, everything it counts, of a named kind or not. */
export interface ScreenRunning {
  agents: number | null
  shells: number | null
  watchers: number | null
  total: number
  /** `total` is everything that runs, as the assistant counts it itself (0: nothing runs). Absent: the screen speaks only
   *  of the kinds it names. */
  whole?: true
}

/** The one reading of Claude Code's `background_tasks` (and of a program
 *  started afresh): the counts, and whether something listed may ask a
 *  question. */
export interface RunningReading extends RunningCount {
  /** true: one listed may ask. false: none, and the list is whole.
   *  undefined: the list may be a cut one and shows none. */
  asks?: boolean
}

/** A list this long may be a cut one (what is kept of another machine's event,
 *  remote-helper/session-files.ts KEEP_LIST_MAX): it can show an agent at work,
 *  never that there is none. */
export const TASKS_MAY_BE_CUT = 128

/** The kinds of background work that ask nobody anything. */
const ASKS_NOTHING: ReadonlySet<string> = new Set(['shell', 'monitor', 'cloud session', 'MCP task'])

/**
 * What a hook event says is still running. Claude Code lists it at the end of
 * a turn and at the end of a sub-agent (`background_tasks`, each with its
 * kind); only the kinds are read, never a description or a command. A program
 * started afresh in the tab runs nothing. undefined: the event says nothing of
 * it. A sub-agent's own end still lists that sub-agent, so it is left out where
 * its id says which it is.
 */
export function runningReadingOf(event: string, payload: unknown, agentId?: string): RunningReading | undefined {
  const p = payload as { background_tasks?: unknown; source?: unknown } | null | undefined
  if (event === 'SessionStart') return !agentId && p?.source === 'startup' ? { agents: 0, shells: 0, watchers: 0 } : undefined
  const tasks = p?.background_tasks
  if (!Array.isArray(tasks)) return undefined
  const counts: RunningCount = { agents: 0, shells: 0, watchers: 0 }
  let mayAsk = false
  for (const t of tasks) {
    const task = t as { id?: unknown; type?: unknown } | null
    const kind = typeof task?.type === 'string' ? task.type : ''
    if (!ASKS_NOTHING.has(kind)) mayAsk = true
    if (event === 'SubagentStop' && agentId && task?.id === agentId) continue
    if (kind === 'shell') counts.shells++
    else if (kind === 'monitor') counts.watchers++
    else {
      counts.agents++
      if (kind === 'workflow') counts.workflows = (counts.workflows ?? 0) + 1
    }
  }
  const asks = mayAsk ? true : tasks.length < TASKS_MAY_BE_CUT ? false : undefined
  return { ...counts, ...(asks === undefined ? {} : { asks }) }
}

/**
 * What the window is told of a hook event: the session, the event's name, the
 * agent that fired it (set on a subagent's or a workflow agent's, never on the
 * main agent's) and whether that one is a workflow's, when, where the event
 * says what is still running, how many of each kind, and whether the main
 * agent's turn ended at its account's limit. Nothing else leaves
 * main for the window: the tool name, the summary and the payload stay with the
 * parts of main that act on an event, which get it whole (HookEvent). The
 * window's readers want these and no more: the canvas page's "any turn event
 * yet" line, the image paste hint that goes when the prompt is sent, and the
 * card's count of what runs.
 */
export interface HookEventSignal {
  sessionId: string
  event: string
  agentId?: string
  /** The agent is a workflow's (Claude Code's `agent_type`, of which only this is passed on). */
  workflowAgent?: true
  running?: RunningCount
  /** The main agent's turn ended because its account has run out (a StopFailure that says so). */
  limit?: true
  ts: number
}

/** The error word of a StopFailure: `error` (Claude Code's), or the names other versions used. */
export function stopErrorOf(payload: unknown): string | undefined {
  const p = payload as { error?: unknown; reason?: unknown; error_type?: unknown; errorType?: unknown } | null | undefined
  const raw = p?.error ?? p?.reason ?? p?.error_type ?? p?.errorType
  return typeof raw === 'string' && raw !== '' ? raw : undefined
}
/** The error words that say the account has run out. A server error or a lost network says nothing of the account. */
const ACCOUNT_RAN_OUT_RE = /^(?:rate_limit|billing)(?:_error)?$/i

/** The window's view of one hook event (HookEventSignal), about 100 bytes
 *  whatever the size of the event. */
export function hookEventSignal(e: HookEvent): HookEventSignal {
  const agentId = typeof e.agentId === 'string' && e.agentId !== '' ? e.agentId : undefined
  return {
    sessionId: e.sessionId,
    event: e.event,
    ...(agentId ? { agentId } : {}),
    // With an agent's id only: the main thread of a session started as a named agent has an agent_type of its own.
    ...(agentId && e.payload?.agent_type === 'workflow-subagent' ? { workflowAgent: true as const } : {}),
    // The counts alone: whether one may ask is main's question.
    ...(e.running ? { running: { agents: e.running.agents, shells: e.running.shells, watchers: e.running.watchers, ...(e.running.workflows ? { workflows: e.running.workflows } : {}) } } : {}),
    // The flag alone, never the error's text. An agent's own end at a limit says nothing of the main agent's: it can
    // run on another model.
    ...(!agentId && e.event === 'StopFailure' && ACCOUNT_RAN_OUT_RE.test(stopErrorOf(e.payload) ?? '') ? { limit: true as const } : {}),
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
