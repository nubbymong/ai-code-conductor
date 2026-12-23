// 2.1.3-beta.42 (#852): the pure half of the real-CLI rights cases
// (codex-rights-conformance.ts), tried on records and requests written by hand.
// Nothing here starts a program.
import { describe, it, expect } from 'vitest'
import { rightsOf, turnContextsIn, conversationIdOf, menuRows, classifyRequest } from './codex-rights-lib'

const context = (payload: object) => JSON.stringify({ timestamp: 't', type: 'turn_context', payload })

describe('the rights a turn_context line says', () => {
  it('reads the older form (sandbox_policy) and the newer one (permission_profile)', () => {
    expect(rightsOf({ approval_policy: 'on-request', approvals_reviewer: 'user', sandbox_policy: { type: 'workspace-write' }, permission_profile: { type: 'disabled' } }))
      .toEqual({ sandbox: 'workspace-write', approval: 'on-request', reviewer: 'user' })
    expect(rightsOf({ approval_policy: 'never', permission_profile: { type: 'disabled' } })).toEqual({ sandbox: 'danger-full-access', approval: 'never', reviewer: null })
    const managed = (file_system: object) => rightsOf({ approval_policy: 'untrusted', permission_profile: { type: 'managed', file_system, network: 'restricted' } }).sandbox
    expect(managed({ type: 'unrestricted' })).toBe('danger-full-access')
    expect(managed({ type: 'restricted', entries: [{ access: 'read' }, { access: 'write' }] })).toBe('workspace-write')
    expect(managed({ type: 'restricted', entries: [{ access: 'read' }] })).toBe('read-only')
    expect(rightsOf({ approval_policy: 'never', permission_profile: { type: 'external' } }).sandbox).toBe('external-sandbox')
    expect(rightsOf({ approval_policy: { granular: {} } })).toEqual({ sandbox: 'unknown', approval: '{"granular":{}}', reviewer: null })
  })

  it('takes the turn_context lines of a record, each with its place, and leaves a broken one', () => {
    const text = [JSON.stringify({ type: 'session_meta', payload: { id: 'x' } }), context({ a: 1 }), '{ half a line', context({ a: 2 }), ''].join('\n')
    expect(turnContextsIn(text)).toEqual([{ at: 1, payload: { a: 1 } }, { at: 3, payload: { a: 2 } }])
  })

  it('takes the conversation id from the record file name', () => {
    expect(conversationIdOf('sessions/2026/12/22/rollout-2026-12-22T01-02-03-0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee.jsonl')).toBe('0199aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee')
    expect(conversationIdOf('sessions/notes.jsonl')).toBeNull()
  })
})

describe("the rows of a menu on Codex's screen", () => {
  it('reads each numbered row and which one is highlighted', () => {
    expect(menuRows(['  Update Model Permissions', '', '› 1. Ask for approval (current)  Codex can read and edit', '     files.', '  2. Approve for me', '  3. Full Access   Codex can edit', '  Press enter to confirm']))
      .toEqual({ rows: ['Ask for approval (current)  Codex can read and edit', 'Approve for me', 'Full Access   Codex can edit'], at: 0 })
    expect(menuRows(['  1. One', '> 2. Two'])).toEqual({ rows: ['One', 'Two'], at: 1 })
    expect(menuRows(['nothing here'])).toEqual({ rows: [], at: -1 })
  })
})

describe('what a model request asks of the stand-in', () => {
  const user = (text: string) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
  const tools = [{ type: 'function', name: 'shell' }, { type: 'namespace', name: 'mcp__conductor__', tools: [{ type: 'function', name: 'p20_first' }] }]

  it('a turn, a tool call, and the result of one', () => {
    expect(classifyRequest({ input: [user('rights turn a-1')], tools })).toEqual({ kind: 'turn', run: 'a-1' })
    expect(classifyRequest({ input: [user('rights tool a-2')], tools })).toEqual({ kind: 'tool', run: 'a-2', call: { name: 'p20_first', namespace: 'mcp__conductor__' } })
    expect(classifyRequest({ input: [user('rights tool a-3')], tools: [{ type: 'function', name: 'mcp__conductor__p20_first' }] }))
      .toEqual({ kind: 'tool', run: 'a-3', call: { name: 'mcp__conductor__p20_first' } })
    expect(classifyRequest({ input: [user('rights tool a-4')], tools: [{ type: 'function', name: 'shell' }] })).toEqual({ kind: 'tool', run: 'a-4', call: null })
    expect(classifyRequest({ input: [user('rights tool a-5'), { type: 'function_call', call_id: 'call_rights_1' }, { type: 'function_call_output', call_id: 'call_rights_1', output: 'p20 tool answer' }], tools }))
      .toEqual({ kind: 'result', run: 'a-5', output: 'p20 tool answer' })
  })

  it("a write is a call of Codex's own command tool, where the request offers it, and its result", () => {
    const offered = [{ type: 'function', name: 'exec_command' }, { type: 'tool_search' }]
    expect(classifyRequest({ input: [user('rights write w-1')], tools: offered })).toEqual({ kind: 'write', run: 'w-1', call: { name: 'exec_command' } })
    expect(classifyRequest({ input: [user('rights write w-2')], tools: [{ type: 'function', name: 'shell' }] })).toEqual({ kind: 'write', run: 'w-2', call: null })
    expect(classifyRequest({ input: [user('rights write w-3'), { type: 'function_call', call_id: 'call_rights_1' }, { type: 'function_call_output', call_id: 'call_rights_1', output: 'wrote in-w-3.txt' }], tools: offered }))
      .toEqual({ kind: 'result', run: 'w-3', output: 'wrote in-w-3.txt' })
  })

  // The real CLI (CI run 51028451422, 0.153.4 and 0.155.1) lists no server
  // tool in the request: it offers `tool_search`, and a tool it finds is called
  // under the namespace its answer names.
  it('a tool Codex defers: searched for, then called as the search names it', () => {
    const deferred = [{ type: 'function', name: 'exec_command' }, { type: 'tool_search' }]
    expect(classifyRequest({ input: [user('rights tool b-1')], tools: deferred })).toEqual({ kind: 'search', run: 'b-1' })
    const found = [{ type: 'namespace', name: 'mcp__conductor', tools: [{ type: 'function', name: 'p20_first' }] }]
    const searched = [user('rights tool b-2'), { type: 'tool_search_call', call_id: 'call_rights_search_1' }, { type: 'tool_search_output', call_id: 'call_rights_search_1', tools: found }]
    expect(classifyRequest({ input: searched, tools: deferred })).toEqual({ kind: 'tool', run: 'b-2', call: { name: 'p20_first', namespace: 'mcp__conductor' } })
    expect(classifyRequest({ input: [...searched.slice(0, 2), { type: 'tool_search_output', call_id: 'call_rights_search_1', tools: [] }], tools: deferred })).toEqual({ kind: 'tool', run: 'b-2', call: null })
    expect(classifyRequest({ input: [...searched, { type: 'function_call', call_id: 'call_rights_2' }, { type: 'function_call_output', call_id: 'call_rights_2', output: 'ok' }], tools: deferred }))
      .toEqual({ kind: 'result', run: 'b-2', output: 'ok' })
  })

  // CI run 51031576235: Codex makes a request of its own beside the turn, with
  // the prompt in it and no tool offered.
  it('a tool prompt in a request that offers no tool is not the turn', () => {
    expect(classifyRequest({ input: [user('rights tool c-1')], tools: [] })).toEqual({ kind: 'other' })
    expect(classifyRequest({ input: [user('rights tool c-1')] })).toEqual({ kind: 'other' })
  })

  it('anything else, a turn already answered among it, asks nothing', () => {
    expect(classifyRequest({ input: [user('hello')], tools })).toEqual({ kind: 'other' })
    expect(classifyRequest({ input: [user('rights turn a-1'), { type: 'message', role: 'assistant', content: [] }], tools })).toEqual({ kind: 'other' })
    expect(classifyRequest({})).toEqual({ kind: 'other' })
  })
})
