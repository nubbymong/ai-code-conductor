// Claude Code's events group (../parts/events.ts): its cells of the checklist
// for status, events and held tools. Status and events are done by the app's
// own code today (built-in rows, held by tests/wp1/provider-conformance.test.ts).
import type { HarnessCell } from '../../../shared/providers/harness'
import { HARNESS_SEAM_GAP } from '../../../shared/providers/harness'
import type { EventsPart } from '../parts/events'

const claudeBuiltIn = (file: string, name: string): HarnessCell => ({ builtIn: { file, export: name } })
const CLAUDE_ATTENTION = claudeBuiltIn('src/main/attention-source.ts', 'attentionForEvent')
const CLAUDE_HOOKS = claudeBuiltIn('src/main/hooks/session-hooks-writer.ts', 'injectHooks')
/** The seam gap: the tool relay a held tab gets is the app's (session-helper/app-wiring.ts useRelayConfig; the tool
 *  config of a tab on this computer is written by this package's own start); this package's configureMcpServer is a
 *  documented no-op, so it is not named as the member that does it. */
const HELD_RELAY_IN_APP_CODE: HarnessCell = { gap: HARNESS_SEAM_GAP }

export const CLAUDE_EVENTS: EventsPart = Object.freeze({
  claim: {
    status: { local: CLAUDE_ATTENTION, helperHere: CLAUDE_ATTENTION, helperThere: CLAUDE_ATTENTION },
    events: { local: CLAUDE_HOOKS, helperHere: CLAUDE_HOOKS, helperThere: { members: ['session.remoteLaunch.launch'] } },
    // Its tool config of a tab on this computer is written by its own start (local-launch.ts); the relay a held tab gets is the app's.
    agentTools: { local: { members: ['session.localLaunch.start', 'session.buildSpawnCommand'] }, helperHere: HELD_RELAY_IN_APP_CODE, helperThere: { members: ['session.remoteLaunch.launch'] } },
  },
})
