// What a hook event means for Needs you is each package's word
// (SessionProvider.eventMeaning), read by the one rule (attention-source.ts):
// the session's own package first, any package's for an event its own says
// nothing of, and a package that throws says nothing.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ warns: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {}, logWarn: (m: unknown) => { h.warns.push(String(m)) } }))

import { composeProviders } from '../../../src/main/providers/compose'
import { tryGetProvider } from '../../../src/main/providers'
import { attentionForEvent, routeAttentionEvent, _resetAttentionSourceForTest, type AttentionFacts } from '../../../src/main/attention-source'
import { claudeEventMeaning } from '../../../src/main/providers/claude/events'
import { codexEventMeaning } from '../../../src/main/providers/codex/events'
import { CODEX_HOOK_EVENTS } from '../../../src/main/providers/codex/hooks'
import { HELPER_HOOK_KINDS } from '../../../src/main/session-helper/protocol'
import type { HookEvent } from '../../../src/shared/hook-types'

composeProviders()

const SID = 'meaning-tab'
const ev = (event: string, payload: Record<string, unknown> = {}): HookEvent => ({ sessionId: SID, event: event as HookEvent['event'], payload, ts: 1 })

/** The rule's pushes for these events, in one session of `facts`. */
function pushesOf(facts: AttentionFacts | undefined, ...events: HookEvent[]): string[] {
  const pushed: string[] = []
  for (const e of events) {
    routeAttentionEvent(e, { assistantOf: () => facts, push: (_sid, on, question) => { pushed.push(on ? (question ? 'question' : 'on') : 'off') } })
  }
  return pushed
}

beforeEach(() => { _resetAttentionSourceForTest(); h.warns.length = 0 })
afterEach(() => { vi.restoreAllMocks() })

describe('each package says what its own hook events mean', () => {
  it('the packages are the ones the registry holds', () => {
    expect(tryGetProvider('claude')!.eventMeaning).toBe(claudeEventMeaning)
    expect(tryGetProvider('codex')!.eventMeaning).toBe(codexEventMeaning)
  })

  it('Claude Code: of the kinds it sends, a request and an MCP question ask, its acting events act, the rest say nothing; of its notifications, idle_prompt waits and the other blocking ones ask', () => {
    // MUTATION: idle_prompt answered as a question.
    const said = Object.fromEntries(HELPER_HOOK_KINDS.map((kind) => [kind, claudeEventMeaning(ev(kind))]).filter(([, meaning]) => meaning !== null))
    expect(said).toEqual({ PermissionRequest: 'asks', Elicitation: 'asks', UserPromptSubmit: 'acting', PreToolUse: 'acting', PostToolUse: 'acting', PostToolUseFailure: 'acting', PermissionDenied: 'acting', ElicitationResult: 'acting', Interrupt: 'acting' })
    const noted = ['permission_prompt', 'idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog', 'auth_success', 'made_up'].map((type) => claudeEventMeaning(ev('Notification', { notification_type: type })))
    expect(noted).toEqual(['asks', 'waits', 'asks', 'asks', 'asks', null, null])
  })

  it('Codex: of the six kinds it sends, a request asks and a prompt and a tool act; it has no word for another CLI\'s events', () => {
    // MUTATION: codexEventMeaning answers for Interrupt or a Notification.
    expect(Object.fromEntries(CODEX_HOOK_EVENTS.map((kind) => [kind, codexEventMeaning(ev(kind))]))).toEqual({
      SessionStart: null, UserPromptSubmit: 'acting', PreToolUse: 'acting', PostToolUse: 'acting', PermissionRequest: 'asks', Stop: null,
    })
    for (const kind of ['Interrupt', 'Elicitation', 'PermissionDenied', 'Notification']) expect(codexEventMeaning(ev(kind, { notification_type: 'permission_prompt' })), kind).toBeNull()
  })
})

describe('the one rule reads the word', () => {
  /** A CLI with names of its own. */
  const own: AttentionFacts = {
    eventMeaning: (e) => ({ MadeUpAsks: 'asks', MadeUpWaits: 'waits', MadeUpMoves: 'acting' } as const)[e.event as 'MadeUpAsks'] ?? null,
  }

  it('an event of a CLI\'s own name that asks raises a question, and its next acting one ends it', () => {
    // MUTATION: the rule's default branch (an event of a CLI's own name) removed.
    expect(pushesOf(own, ev('MadeUpAsks'), ev('MadeUpMoves'))).toEqual(['question', 'off'])
  })

  it('one that only waits for the next prompt raises no question', () => {
    // MUTATION: the rule reads the Notification type by name in place of the word.
    expect(pushesOf(own, ev('MadeUpWaits'))).toEqual(['on'])
    expect(attentionForEvent(ev('MadeUpWaits'), own)).toBe(true)
  })

  it('an event the session\'s own package says nothing of is read by another\'s word, for a session of any assistant and of none', () => {
    // MUTATION: the session's own package alone is asked.
    expect(pushesOf(own, ev('PermissionRequest'))).toEqual(['question'])
    _resetAttentionSourceForTest()
    expect(pushesOf(undefined, ev('PermissionRequest'), ev('Interrupt'))).toEqual(['question', 'off'])
    expect(attentionForEvent(ev('Interrupt'), tryGetProvider('codex')!)).toBe(false)
    expect(attentionForEvent(ev('MadeUpAsks'))).toBeNull()
  })

  it('an acting event of a CLI\'s own name answers nothing asked for another call', () => {
    // MUTATION: the default branch ends every question of its agent, whatever call it names.
    expect(pushesOf(own, ev('MadeUpAsks', { tool_use_id: 'c1' }), ev('MadeUpMoves', { tool_use_id: 'c2' }))).toEqual(['question'])
    expect(pushesOf(own, ev('MadeUpMoves', { tool_use_id: 'c1' }))).toEqual(['off'])
  })

  it('and nothing another agent asked', () => {
    // MUTATION: the default branch ends every question of the session.
    expect(pushesOf(own, ev('MadeUpAsks', { agent_id: 'a1' }), ev('MadeUpMoves', { agent_id: 'a2' }))).toEqual(['question'])
    expect(pushesOf(own, ev('MadeUpMoves', { agent_id: 'a1' }))).toEqual(['off'])
  })

  it('a package\'s word decides for the three names that ask: one given another meaning raises no question', () => {
    // MUTATION: the rule goes by these names whatever the word says.
    const moves: AttentionFacts = { eventMeaning: () => 'acting' }
    for (const e of [ev('PermissionRequest'), ev('Elicitation'), ev('Notification', { notification_type: 'permission_prompt' })]) {
      _resetAttentionSourceForTest()
      expect(attentionForEvent(e, moves), e.event).toBe(false)
      expect(pushesOf(moves, e), e.event).toEqual(['off'])
    }
  })

  it('an answer that is none of the three words says nothing, the session\'s own package\'s or another\'s', () => {
    // MUTATION: any truthy answer counts as a word, the session's own package's or another's.
    const table: AttentionFacts = { eventMeaning: (e) => ({ MadeUpAsks: 'asks' } as const)[e.event as 'MadeUpAsks'] ?? null }
    expect(attentionForEvent(ev('constructor'), table)).toBeNull()
    expect(pushesOf(table, ev('constructor'))).toEqual([])
    vi.spyOn(tryGetProvider('claude')!, 'eventMeaning').mockImplementation((() => () => 'no word') as never)
    expect(attentionForEvent(ev('constructor'))).toBeNull()
  })

  it('a package that throws while it is asked for another\'s session never stops the next one\'s word', () => {
    // MUTATION: the try around another package's word removed.
    vi.spyOn(tryGetProvider('claude')!, 'eventMeaning').mockImplementation(() => { throw new Error('made up') })
    expect(attentionForEvent(ev('PermissionRequest'))).toBe(true)
  })

  it('and is said in the log once, however many events it is asked of', () => {
    // MUTATION: the once-only set of the packages that threw removed.
    vi.spyOn(tryGetProvider('codex')!, 'eventMeaning').mockImplementation(() => { throw new Error('made up') })
    expect(attentionForEvent(ev('SessionStart'))).toBeNull()
    expect(attentionForEvent(ev('SessionStart'))).toBeNull()
    expect(h.warns).toEqual(['[attention] codex could not say what a hook event means, so such an event means nothing'])
  })

  it('a package that throws says nothing: the event means nothing, and no other package is asked for it', () => {
    // MUTATION: a throw of the session's own package falls back to the others' words.
    const broken: AttentionFacts = { eventMeaning: () => { throw new Error('made up') } }
    expect(attentionForEvent(ev('PermissionRequest'), broken)).toBeNull()
    expect(pushesOf(broken, ev('PermissionRequest'))).toEqual([])
    // A turn's end is still the rule's own.
    pushesOf(undefined, ev('PermissionRequest'))
    expect(pushesOf(broken, ev('Stop'))).toEqual(['off'])
  })
})
