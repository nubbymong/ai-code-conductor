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

/** What Start browser says while Vision is off (2.1.3-beta.39): the answer of
 *  vision:launch, and the reason on the Services menu's refused entry. */
export const VISION_OFF_REASON = 'Vision is off'

/** Whether Vision's browser is wanted: the master on and Vision not saved off
 *  (an absent key is on). The one rule main acts on (conductor-tools-switch.ts
 *  visionBrowserWanted, through its checked read) and the Services menu draws
 *  its refusal by. */
export function visionBrowserWantedBy(master: boolean, vision: boolean | undefined): boolean {
  return master && vision !== false
}
