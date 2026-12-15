// The built-in tools' per-group switches (Settings, General, Built-in Tools)
// as the saved settings hold them, read by one rule: only true or false
// counts, and anything else reads as absent, so that group is on (settings
// saved before the switches existed keep them on).
//
// Pure, with no import that reaches Electron: the checked settings read on
// this computer (conductor-tools-switch.ts) and a launch on another machine
// (providers/codex/remote-launch.ts, which core asks under plain Node too)
// both read the switches by it.
import type { AgentToolRow } from '../shared/agent-tools'

/** The saved group switches in `raw` (the settings' `conductorTools`). */
export function conductorToolGroupSwitches(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    // A plain assignment to `__proto__` already ignores a boolean; the name
    // is skipped so a later rewrite (defineProperty, fromEntries) cannot
    // carry it as a key of its own either.
    if (typeof value === 'boolean' && key !== '__proto__') out[key] = value
  }
  return out
}

/** The Agent tools page's in-use rows (2.1.3-beta.38; one per review tool from
 *  2.1.3-beta.39), defined once in shared/agent-tools.ts. */
export type { AgentToolRow }

/**
 * Which row each tool belongs to, by the switch it is registered under
 * (conductor-mcp-server.ts createServer): the vision tools under Vision, the
 * canvas tools under Agent Canvas (no switch of its own: the master's), and
 * each review tool under its own review switch, a row each (the saved keys'
 * own names). A session counts for a row from its first call of one of its
 * tools in its launch (conductor-mcp-server.ts noteAgentToolCall). The vision
 * and canvas lists are also the ones a launch on another machine reads
 * (providers/codex/conductor-tools.ts).
 */
export const AGENT_TOOL_ROWS: Readonly<Record<AgentToolRow, readonly string[]>> = Object.freeze({
  vision: [
    'vision_status', 'vision_navigate', 'vision_back', 'vision_forward', 'vision_reload',
    'vision_screenshot', 'vision_click', 'vision_type', 'vision_scroll', 'vision_eval',
    'vision_url', 'vision_title', 'vision_text', 'vision_html', 'vision_wait',
    'vision_tabs', 'vision_tab', 'vision_setViewport',
  ],
  canvas: [
    'canvas_snapshot', 'canvas_render', 'canvas_review', 'canvas_resolve',
    'canvas_verdict', 'canvas_version_verdict', 'canvas_pick', 'canvas_complete',
    // 2.1.3-beta.31: the session's decisions not yet with the agent.
    'canvas_inbox',
  ],
  codexReview: ['codex_review'],
  claudeReview: ['claude_review'],
})

/** The tools in no row, never noted: app_state (Ask Conductor's mod reads it
 *  every few seconds), fetch_host_screenshot, and the tool under the master
 *  alone. With AGENT_TOOL_ROWS the list is closed: a name the server
 *  registers in neither fails tests/unit/main/agent-tools-in-use.test.ts. */
export const TOOLS_IN_NO_ROW: readonly string[] = Object.freeze(['app_state', 'fetch_host_screenshot', 'open_in_app_browser'])

/** The row a tool belongs to, or null for a tool in none. */
export function agentToolRowOf(toolName: string): AgentToolRow | null {
  for (const row of Object.keys(AGENT_TOOL_ROWS) as AgentToolRow[]) {
    if (AGENT_TOOL_ROWS[row].includes(toolName)) return row
  }
  return null
}
