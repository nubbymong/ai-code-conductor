// The Conductor MCP server's `app_state` tool (2.1.3-beta.34, the approved
// "Ask Conductor with mods" v2, canvas 5811407c): the app's live state, read
// only, for an Ask Conductor session. The session's mod draws the band above
// the prompt and the /machines and /accounts panes from it, and the model
// reads it when asked about the machines, their helpers or the accounts.
//
// It reaches nothing else. It takes no argument, writes nothing, starts
// nothing, and answers only what the window last handed main
// (app-state-store.ts), which is the allowlist's fields and nothing more
// (shared/ask-app-state.ts readAskAppState). It is offered on a connection
// whose session the server authenticated (the per-session credential binds
// the connection to that session, conductor-mcp-server.ts
// authenticateMcpRequest) and whose session is an Ask Conductor launch on
// Claude Code (ask-sessions.ts), with the Conductor tools switch on; any
// other session is never offered it, and a call is asked again whether the
// bound session is still one.
import { askAppStateNow } from './app-state-store'
import { isAskConductorSession } from './ask-sessions'
import { peekClaudeCliVersion } from '../claude-cli-version'

export const APP_STATE_TOOL = 'app_state'

export const APP_STATE_TOOL_DESCRIPTION =
  'Read the AI Code Conductor app\'s live state, read only: each machine (This computer and every added machine) with its state, its session helper\'s health and version, its Claude Code version and the sessions on it (working, needs you, idle); and each account with its weekly share used, its band (green under 50%, amber from 50%, red from 90%), the hours to its weekly reset and the session using it. Call it when asked which machines are online, whether a helper needs a check, or which account has room this week. It changes nothing.'

/** Whether a connection is offered the tool: the Conductor tools switch on,
 *  and the session the server authenticated is an Ask Conductor launch. */
export function offerAppStateTool(o: { toolsMaster: boolean; boundSessionId: string | null }): boolean {
  return o.toolsMaster && o.boundSessionId !== null && isAskConductorSession(o.boundSessionId)
}

type ToolAnswer = { content: Array<{ type: 'text'; text: string }>; isError?: true }

/** A Claude Code version as main read it ("2.1.337"), or null. */
function versionOrNull(v: string | null): string | null {
  return typeof v === 'string' && /^\d{1,6}(\.\d{1,6}){2}(-[0-9A-Za-z.]{1,24})?$/.test(v) ? v : null
}

/** The tool's answer for the bound session, now. This computer's Claude
 *  Code version is main's own reading (claude-cli-version.ts), which the
 *  window does not hold. */
export function appStateAnswer(boundSessionId: string | null, now: number = Date.now(), localClaudeCode: string | null = peekClaudeCliVersion()): ToolAnswer {
  if (boundSessionId === null || !isAskConductorSession(boundSessionId)) {
    return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Only Ask Conductor reads the app state.' }) }], isError: true }
  }
  const held = askAppStateNow(now)
  if (!held) {
    return { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'The app has not shared its state yet. Try again in a few seconds.' }) }], isError: true }
  }
  const here = versionOrNull(localClaudeCode)
  const machines = held.state.machines.map((m) => (m.here && m.claudeCode === null && here ? { ...m, claudeCode: here } : m))
  return { content: [{ type: 'text', text: JSON.stringify({ ok: true, live: held.live, ...held.state, machines }) }] }
}

/** The MCP server's `tool` method, as this module uses it. */
interface ToolHost {
  tool: (name: string, description: string, shape: Record<string, never>, handler: () => Promise<ToolAnswer>) => unknown
}

/** Registers the tool on one connection's server, bound to its session. */
export function registerAppStateTool(server: ToolHost, boundSessionId: () => string | null): void {
  server.tool(APP_STATE_TOOL, APP_STATE_TOOL_DESCRIPTION, {}, async () => appStateAnswer(boundSessionId()))
}
