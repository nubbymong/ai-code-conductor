// #855: a question the assistant asks the user (Codex: its tool
// request_user_input) raises Needs you, and its PostToolUse or the next prompt
// clears it. One rule for every assistant: the assistant's package names the
// tools it asks by (SessionProvider.questionTools) and attention-source.ts, the
// module Claude Code's tabs go through, maps the start of such a call. Shown for
// a tab here (the hooks gateway), a tab through the session helper here, and a
// tab on another machine, each by its own way into the app.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { HookEvent } from '../../../src/shared/hook-types'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: vi.fn() }))

const { setGateway } = await import('../../../src/main/hooks/index')
const { feedEntryOf } = await import('../../../src/main/hooks/hooks-gateway')
const signals = await import('../../../src/main/session-signals/hooks')
const { startSessionSignals, helperHookEvent, beginHelperHooks } = await import('../../../src/main/session-signals')
const { startAttentionSource, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { CodexProvider } = await import('../../../src/main/providers/codex')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { CODEX_REMOTE_HOOK_KEEP, codexRemoteHookFields } = await import('../../../src/main/providers/codex/remote-status')
import { MAIN_INDEX, block, runCut } from '../../helpers/main-index-cut'

const TAB = 'tab-question'
const CONVERSATION = '8f0c2b1e-5d4a-4c3b-9a2f-1e0d9c8b7a65'
const TURN = '01a0ef84-4e89-7613-a2b3-d39e98c11bb2'
/** The name Codex's hook events carry for its question tool (codex-rs: handlers/mod.rs, function_hook_tool_name). */
const ASK = 'request_user_input'

/** A hook payload as Codex writes it, with the prompt and input a remote cut must drop. */
const raw = (event: string, tool?: string, callId?: string): Record<string, unknown> => ({
  hook_event_name: event,
  session_id: CONVERSATION,
  turn_id: TURN,
  ...(tool ? { tool_name: tool, tool_input: { questions: [{ header: 'h', question: 'Which one?' }] } } : {}),
  ...(callId ? { tool_use_id: callId } : {}),
})

/** The three ways a hook event reaches the app. */
type Route = { name: string; send: (tab: string, payload: Record<string, unknown>) => void }

let gatewayHeard: ((e: HookEvent) => void) | null = null
const gateway: Route = {
  name: 'a tab here (the hooks gateway)',
  send: (tab, payload) => { gatewayHeard!(feedEntryOf(tab, String(payload.hook_event_name), payload)) },
}
const helperHere: Route = {
  name: 'a tab through the session helper here',
  send: (tab, payload) => { helperHookEvent(tab, { kind: String(payload.hook_event_name), payload }) },
}
const otherMachine: Route = {
  name: 'a tab on another machine',
  send: (tab, payload) => {
    // The cut the app makes of a remote event (remote-helper/signals.ts): the
    // launch's kept fields, then each field in Codex's own shape.
    const kept = Object.fromEntries(Object.entries(payload).filter(([k]) => CODEX_REMOTE_HOOK_KEEP.includes(k)))
    helperHookEvent(tab, { kind: String(payload.hook_event_name), payload: codexRemoteHookFields(kept) }, { remote: true })
  },
}
const ROUTES = [gateway, helperHere, otherMachine]

/** What the assistant's package declares, as the app asks it (no name check). */
const toolsByTab = new Map<string, readonly string[] | undefined>()
const codexTabs = new Set<string>()
let pushed: Array<[string, boolean]> = []

beforeEach(() => {
  signals._resetHookSignalsForTest()
  _resetAttentionSourceForTest()
  gatewayHeard = null
  pushed = []
  toolsByTab.clear()
  codexTabs.clear()
  setGateway({
    registerSession: () => 'token',
    unregisterSession: () => {},
    hasSecret: () => true,
    setSessionEndedSink: () => {},
    status: () => ({ enabled: true, listening: true, port: 19334 }),
    start: async () => ({ enabled: true, listening: true, port: 19334 }),
    stop: async () => {},
    subscribe: (cb) => { gatewayHeard = cb; return () => {} },
  })
  startSessionSignals({ onTranscriptPath: () => {}, emit: () => {} })
  startAttentionSource({
    assistantOf: (id) => ({ questionTools: toolsByTab.get(id), ...(codexTabs.has(id) ? { attentionHooks: new CodexProvider().attentionHooks } : {}) }),
    push: (sid, v) => { pushed.push([sid, v]) },
  })
  beginHelperHooks(TAB)
})
afterEach(() => { vi.restoreAllMocks() })

const took = (): Array<boolean> => pushed.splice(0).map(([sid, v]) => { expect(sid).toBe(TAB); return v })

describe('the Codex package names the tool it asks the user by, Claude Code\'s names none', () => {
  it('declares request_user_input', () => {
    expect(new CodexProvider().questionTools).toEqual([ASK])
  })
  it('Claude Code tells of a question by its Notification, so it declares none', () => {
    expect((new ClaudeProvider() as { questionTools?: readonly string[] }).questionTools).toBeUndefined()
  })
})

describe.each(ROUTES)('a question Codex asks: $name', (route) => {
  beforeEach(() => { codexTabs.add(TAB); toolsByTab.set(TAB, new CodexProvider().questionTools) })

  it('raises Needs you, and the answer (its PostToolUse) clears it', () => {
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    expect(took()).toEqual([true])
    route.send(TAB, raw('PostToolUse', ASK, 'call_q'))
    expect(took()).toEqual([false])
  })

  it('the next prompt clears it too', () => {
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    expect(took()).toEqual([true])
    route.send(TAB, raw('UserPromptSubmit'))
    expect(took()).toEqual([false])
  })

  it('every other PreToolUse clears, as before', () => {
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    route.send(TAB, raw('PreToolUse', 'shell', 'call_s'))
    expect(took()).toEqual([true, false])
  })

  it('an approval form beside it works as before: the question never ends the wait for the approval', () => {
    // The approval's own PreToolUse, then its request: the dot is up.
    route.send(TAB, raw('PreToolUse', 'Bash', 'call_a'))
    route.send(TAB, raw('PermissionRequest', 'Bash'))
    expect(took()).toEqual([false, true])
    // A question beside it: still up; its answer does not end the approval's wait.
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    route.send(TAB, raw('PostToolUse', ASK, 'call_q'))
    expect(took()).toEqual([true])
    // The approved call ran: cleared.
    route.send(TAB, raw('PostToolUse', 'Bash', 'call_a'))
    expect(took()).toEqual([false])
  })

  it('the approval request first, then the question, then the approval\'s own call: the question is never taken as that call', () => {
    route.send(TAB, raw('PermissionRequest', 'Bash'))
    expect(took()).toEqual([true])
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    route.send(TAB, raw('PostToolUse', ASK, 'call_q'))
    expect(took()).toEqual([true])
    route.send(TAB, raw('PreToolUse', 'Bash', 'call_a'))
    expect(took()).toEqual([])
    route.send(TAB, raw('PostToolUse', 'Bash', 'call_a'))
    expect(took()).toEqual([false])
  })
})

describe.each(ROUTES)('an assistant that names no question tool is mapped as before: $name', (route) => {
  it('a PreToolUse clears, whatever its tool is called; its Notification raises', () => {
    route.send(TAB, raw('PreToolUse', ASK, 'call_q'))
    expect(took()).toEqual([false])
  })
})

describe('the wiring in src/main/index.ts hands the attention source the session\'s assistant\'s tools', () => {
  it('a run\'s assistant, else the one holding its gateway token (a kept tab not shown yet); none for a plain shell', () => {
    const at = MAIN_INDEX.indexOf('startAttentionSource(')
    expect(at).toBeGreaterThanOrEqual(0)
    const codex = new CodexProvider()
    const claude = new ClaudeProvider()
    const wired = runCut<{ assistantOf: (id: string) => { questionTools?: readonly string[] } | undefined }>(block(MAIN_INDEX, at + 'startAttentionSource('.length), {
      providerOfSession: (id: string) => ({ live: 'codex', other: 'claude' } as Record<string, string>)[id] ?? null,
      gatewayTokenProvider: (id: string) => (id === 'unseen' ? 'codex' : null),
      tryGetProvider: (id: string) => ({ codex, claude } as Record<string, unknown>)[id] ?? null,
    })
    expect(wired.assistantOf('live')?.questionTools).toEqual([ASK])
    expect(wired.assistantOf('unseen')?.questionTools).toEqual([ASK])
    expect(wired.assistantOf('other')).toBe(claude)
    expect(wired.assistantOf('shell')).toBeUndefined()
  })
})
