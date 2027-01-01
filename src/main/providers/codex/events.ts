// Codex's events group (../parts/events.ts): its cells of the checklist for
// status, events and held tools.
import type { HarnessCell } from '../../../shared/providers/harness'
import type { EventsPart } from '../parts/events'

/** Working, Needs you and done (2.1.3-beta.44). Needs you comes from its hook events (attentionHooks says which), the turn
 *  and what it keeps running from its screen's words, its events listing nothing of that. */
const CODEX_STATE_SCREEN = ['descriptor.turnOnScreen', 'descriptor.backgroundTasksOnScreen', 'descriptor.runningFromScreenOnly'] as const
const codexStatus = (...events: string[]): HarnessCell => ({ members: ['session.attentionHooks', ...events, ...CODEX_STATE_SCREEN] })

export const CODEX_EVENTS: EventsPart = Object.freeze({
  claim: {
    status: { local: codexStatus('session.lifecycle.hookEvent'), helperHere: codexStatus('session.heldHookKinds'), helperThere: codexStatus('session.remoteLaunch.hookFields') },
    events: {
      local: { members: ['session.prepareSessionHooks', 'session.lifecycle.hookEvent'] },
      helperHere: { members: ['session.heldHookKinds', 'session.rewriteSessionHooks'] },
      helperThere: { members: ['session.remoteLaunch.hookFields', 'session.remoteLaunch.launch'] },
    },
    agentTools: {
      local: { members: ['session.localLaunch.start', 'session.buildSpawnCommand'] },
      helperHere: { members: ['session.heldToolLaunch'] },
      helperThere: { members: ['session.remoteLaunch.launch'] },
    },
  },
})
