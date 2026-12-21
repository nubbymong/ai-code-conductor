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
 *  name of a saved switch, except Agent Canvas, which has none.
 *
 *  The review rows follow the provider list: a provider added to it adds a row
 *  key here, and the compiler then finds each place that must answer for it
 *  (conductor-tools-groups.ts AGENT_TOOL_ROWS, the page's rows). */
export type AgentToolRow = 'vision' | 'canvas' | AgentReviewRow
export const AGENT_TOOL_ROW_KEYS: readonly AgentToolRow[] = ['vision', 'canvas', ...AGENT_REVIEW_ROW_KEYS]

/** The channel's answer: for each row, the ids of the sessions using it now.
 *  Row keys and session ids, nothing else. */
export type AgentToolsInUse = Record<AgentToolRow, string[]>

/** What Start browser says while Vision is off (2.1.3-beta.39): the answer of
 *  vision:launch and vision:start, and the reason on the Services menu's
 *  refused entry. */
export const VISION_OFF_REASON = 'Vision is off'
/** The same, while the master is off: the switch that is off is Agent tools',
 *  and Vision's own switch (its position is kept) is not the cause. */
export const TOOLS_OFF_REASON = 'Agent tools are off'

/** Whether Vision's browser is wanted: the master on and Vision not saved off
 *  (an absent key is on). The one rule main acts on (conductor-tools-switch.ts
 *  visionBrowserWanted, through its checked read) and the Services menu draws
 *  its refusal by. */
export function visionBrowserWantedBy(master: boolean, vision: boolean | undefined): boolean {
  return master && vision !== false
}

/** Why Vision's browser is not wanted, in the words of the switch that is off:
 *  Agent tools when the master is (whatever Vision's own switch says), else
 *  Vision; null while it is wanted. The one reason main refuses a launch by
 *  and the Services menu shows. */
export function visionBrowserOffReason(master: boolean, vision: boolean | undefined): string | null {
  if (visionBrowserWantedBy(master, vision)) return null
  return master ? VISION_OFF_REASON : TOOLS_OFF_REASON
}

/** What a vision tool answers when the browser is not there: why (a switch is
 *  off, and where to turn it on), or how to start it (`offReason` null). A
 *  session started while Vision was on keeps its vision tools after the switch
 *  goes off, so its next call reaches this. */
export function visionUnavailableWords(offReason: string | null): string {
  if (offReason === null) return "Vision not connected. Use Start browser in the MCP server row's menu in Services to start the browser."
  return `${offReason}. Turn ${offReason === TOOLS_OFF_REASON ? 'them' : 'it'} on from the Agent tools page to use the browser tools.`
}

/** 2.1.3-beta.42 (#787): Vision's browser starts at the first vision call and
 *  ends after this many minutes with no call and none running. The agent is
 *  told (the tool descriptions), the person is told (the Services row, the
 *  Feature Guide), and main ends it by this one number. */
export const VISION_IDLE_MINUTES = 15
/** How long a vision call waits for the browser it started to answer: inside
 *  the tool's own time limit, so the call says what went wrong instead of
 *  being cut off. */
export const VISION_START_WAIT_SECONDS = 30

/** What a call is told after Stop browser: it was stopped by the person, and
 *  the next call does not start it again; Start browser does. */
export function visionStoppedWords(): string {
  return "Vision's browser was stopped from Services. Use Start browser in the MCP server row's menu in Services to start it again."
}

/** What a call is told when the browser it started could not be started. One line. */
export function visionCouldNotStartWords(reason: string): string {
  return `Vision's browser could not be started: ${reason}`
}

/** What a call is told when the browser started and did not answer in time
 *  (and, when the program could not be run, why). One line. */
export function visionNoAnswerWords(problem: string | null): string {
  return `Vision's browser did not answer within ${VISION_START_WAIT_SECONDS} s${problem ? ` (${problem})` : ''}. Call again to try it once more.`
}

/** What a session is told, once, when its page was taken by the idle end. */
export function visionPageGoneWords(): string {
  return `Vision's browser was closed after ${VISION_IDLE_MINUTES} minutes without a vision call, so the page this session had open is gone. Open it again with vision_navigate.`
}
