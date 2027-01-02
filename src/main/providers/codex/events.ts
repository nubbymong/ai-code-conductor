// Codex's events group (../parts/events.ts): what its hook events mean for
// Needs you, and its cells of the checklist for status, events and held tools.
import type { HarnessCell } from '../../../shared/providers/harness'
import type { HookEvent } from '../../../shared/hook-types'
import type { EventMeaning } from '../types'
import type { EventsPart } from '../parts/events'

/** The hook events of Codex that are a question to the user, and that show
 *  someone is acting (hooks.ts CODEX_HOOK_EVENTS; SessionStart and Stop say
 *  neither). */
const CODEX_QUESTION_EVENTS: ReadonlySet<string> = new Set(['PermissionRequest'])
const CODEX_ACTING_EVENTS: ReadonlySet<string> = new Set(['UserPromptSubmit', 'PreToolUse', 'PostToolUse'])

/** What one hook event of Codex means for Needs you (SessionProvider.eventMeaning). */
export function codexEventMeaning(e: HookEvent): EventMeaning | null {
  if (CODEX_QUESTION_EVENTS.has(e.event)) return 'asks'
  if (CODEX_ACTING_EVENTS.has(e.event)) return 'acting'
  return null
}

/** Working, Needs you and done (2.1.3-beta.44). Needs you comes from its hook events (attentionHooks says which), the turn
 *  and what it keeps running from its screen's words, its events listing nothing of that. */
const CODEX_STATE_SCREEN = ['descriptor.turnOnScreen', 'descriptor.backgroundTasksOnScreen', 'descriptor.runningFromScreenOnly'] as const
const codexStatus = (...events: string[]): HarnessCell => ({ members: ['session.eventMeaning', 'session.attentionHooks', ...events, ...CODEX_STATE_SCREEN] })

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
