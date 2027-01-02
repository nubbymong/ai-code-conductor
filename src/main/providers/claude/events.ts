// Claude Code's events group (../parts/events.ts): what its hook events mean
// for Needs you, and its cells of the checklist for status, events and held
// tools (held by tests/wp1/provider-conformance.test.ts).
import type { HarnessCell } from '../../../shared/providers/harness'
import type { HookEvent } from '../../../shared/hook-types'
import type { EventMeaning } from '../types'
import type { EventsPart } from '../parts/events'

// Notification types that mean "the assistant is blocked waiting on the USER" --
// each raises the sidebar attention pulse (#274). The original set was just the
// idle and permission prompts, but Claude Code has since added more
// user-blocking notifications, and a session sitting on ANY of them is the same
// state: it waits, silently, until the user acts.
//   - permission_prompt      a tool use is awaiting the user's Yes/No
//   - idle_prompt            Claude finished ~60s ago; awaiting the next prompt
//   - agent_needs_input      a (sub)agent escalated a decision to the user,
//                            e.g. a subagent that cannot self-approve a command
//   - elicitation_dialog     an MCP tool is asking the user a structured question
//   - elicitation_url_dialog ...via a URL / OAuth-style prompt
// Informational notifications (auth_success, agent_completed,
// elicitation_complete, elicitation_response) are NOT here: they do not block
// the user, so they neither raise nor clear. An unknown type is ignored rather
// than spuriously pulsing.
// Exported for the test that pins them.
export const ATTENTION_NOTIFICATIONS: ReadonlySet<string> = new Set([
  'permission_prompt', 'idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
])
/** The one of them that is no question: a finished turn waiting for its next prompt. */
const WAITING_NOTIFICATION = 'idle_prompt'
/** The events that are themselves a question to the user. */
export const ATTENTION_RAISE_EVENTS: ReadonlySet<string> = new Set(['PermissionRequest', 'Elicitation'])
/** The events that show someone is acting again, or that a question was answered
 *  or called off: each ends the questions it is about, never another agent's. */
export const ATTENTION_CLEAR_EVENTS: ReadonlySet<string> = new Set([
  'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionDenied', 'ElicitationResult', 'Interrupt',
])

/** What one hook event of Claude Code means for Needs you (SessionProvider.eventMeaning). */
export function claudeEventMeaning(e: HookEvent): EventMeaning | null {
  if (e.event === 'Notification') {
    const t = (e.payload as { notification_type?: string }).notification_type
    if (typeof t !== 'string' || !ATTENTION_NOTIFICATIONS.has(t)) return null
    return t === WAITING_NOTIFICATION ? 'waits' : 'asks'
  }
  if (ATTENTION_RAISE_EVENTS.has(e.event)) return 'asks'
  if (ATTENTION_CLEAR_EVENTS.has(e.event)) return 'acting'
  return null
}

/** Needs you comes from its hook events (eventMeaning says what each means). */
const claudeStatus = (...members: string[]): HarnessCell => ({ members: ['session.eventMeaning', ...members] })

export const CLAUDE_EVENTS: EventsPart = Object.freeze({
  claim: {
    status: { local: claudeStatus(), helperHere: claudeStatus('session.heldHookKinds'), helperThere: claudeStatus('session.remoteLaunch.launch') },
    // The hooks of a tab on this computer are written by its own start (local-launch.ts).
    events: {
      local: { members: ['session.localLaunch.start', 'session.removeSessionHooks'] },
      helperHere: { members: ['session.useHelperHooks', 'session.heldHookKinds'] },
      helperThere: { members: ['session.remoteLaunch.launch'] },
    },
    // Its tool config of a tab on this computer is written by its own start too; a held tab's is switched to the helper's relay.
    agentTools: {
      local: { members: ['session.localLaunch.start', 'session.buildSpawnCommand'] },
      helperHere: { members: ['session.useHelperTools'] },
      helperThere: { members: ['session.remoteLaunch.launch'] },
    },
  },
})
