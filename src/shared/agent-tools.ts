// The Agent tools page (2.1.3-beta.38): its rows, and what its one channel
// (agentTools:inUse) answers. One definition for main (conductor-tools-groups.ts
// and ipc/agent-tools-handlers.ts), the preload bridge and the page.
import { PROVIDER_IDS, type ProviderId } from './providers/ids'

/** A review row's key: the name of the saved switch its tool is offered under
 *  (settings conductorTools `<provider>Review`; 2.1.3-beta.39). Built from the
 *  provider list, as those saved keys are named, so this file names no
 *  provider. */
export type AgentReviewRow = `${ProviderId}Review`
export const AGENT_REVIEW_ROW_KEYS: readonly AgentReviewRow[] = PROVIDER_IDS.map((id): AgentReviewRow => `${id}Review`)

/** The rows, Vision and Agent Canvas, then one for each review tool (2.1.3-beta.39:
 *  the in-use read is per review tool, not one row for both). Each is the
 *  name of a saved switch, except Agent Canvas, which has none. */
export type AgentToolRow = 'vision' | 'canvas' | AgentReviewRow
export const AGENT_TOOL_ROW_KEYS: readonly AgentToolRow[] = ['vision', 'canvas', ...AGENT_REVIEW_ROW_KEYS]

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
