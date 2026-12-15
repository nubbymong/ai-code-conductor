// The Agent tools page (2.1.3-beta.38): its rows, and what its one channel
// (agentTools:inUse) answers. One definition for main (conductor-tools-groups.ts
// and ipc/agent-tools-handlers.ts), the preload bridge and the page.

/** The page's rows, in its order, each a switch of Settings, General,
 *  Built-in Tools. */
export const AGENT_TOOL_ROW_KEYS = ['vision', 'canvas', 'review'] as const
export type AgentToolRow = typeof AGENT_TOOL_ROW_KEYS[number]

/** The channel's answer: for each row, the ids of the sessions using it now.
 *  Row keys and session ids, nothing else. */
export type AgentToolsInUse = Record<AgentToolRow, string[]>
