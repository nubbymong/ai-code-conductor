// What raises and what clears a session's attention indicator, from the hook
// events the gateway delivers (attention-source.ts). The lists are Claude
// Code's own words (providers/claude/events.ts), which an assistant's events
// are read by where its package says nothing of one; these cases pin them.
import { describe, it, expect, afterEach } from 'vitest'
import { HOOK_EVENT_KINDS } from '../../../src/shared/hook-types'
import { attentionForEvent, _resetAttentionSourceForTest } from '../../../src/main/attention-source'
import { ATTENTION_NOTIFICATIONS, ATTENTION_RAISE_EVENTS, ATTENTION_CLEAR_EVENTS } from '../../../src/main/providers/claude/events'
import { composeProviders } from '../../../src/main/providers/compose'

composeProviders()

const SID = 'attn-vocab-1'

afterEach(() => { _resetAttentionSourceForTest() })

describe('the attention indicator: what raises it and what clears it', () => {
  it('every user-blocking notification type raises, and the informational ones do not', () => {
    expect([...ATTENTION_NOTIFICATIONS].sort()).toEqual(['agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog', 'idle_prompt', 'permission_prompt'])
    for (const t of ATTENTION_NOTIFICATIONS) {
      expect(attentionForEvent({ sessionId: SID, event: 'Notification', payload: { notification_type: t }, ts: 0 }), t).toBe(true)
    }
    for (const t of ['auth_success', 'agent_completed', 'elicitation_complete', 'elicitation_response', 'a_type_nobody_knows']) {
      expect(attentionForEvent({ sessionId: SID, event: 'Notification', payload: { notification_type: t }, ts: 0 }), t).toBeNull()
    }
  })

  it('over every hook event the gateway knows: a question\'s own events raise, the events of someone acting clear, and nothing else says either (a Notification by its type)', () => {
    expect([...ATTENTION_RAISE_EVENTS].sort()).toEqual(['Elicitation', 'PermissionRequest'])
    expect([...ATTENTION_CLEAR_EVENTS].sort()).toEqual(['ElicitationResult', 'Interrupt', 'PermissionDenied', 'PostToolUse', 'PostToolUseFailure', 'PreToolUse', 'UserPromptSubmit'])
    for (const ev of HOOK_EVENT_KINDS) {
      const v = attentionForEvent({ sessionId: SID, event: ev, payload: {}, ts: 0 })
      if (ATTENTION_RAISE_EVENTS.has(ev)) expect(v, ev).toBe(true)
      else if (ATTENTION_CLEAR_EVENTS.has(ev)) expect(v, ev).toBe(false)
      else expect(v, ev).toBeNull()
    }
  })
})
