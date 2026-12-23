// The model stand-in of the real-Codex check (#855, #857), held to what Codex
// 0.179.0 was seen to send: beside the turn's own request it sends another with
// the same user text that offers only apply_patch, and on macOS that one came
// before the call. A side request is not the turn's answer. A loopback server
// and made-up requests only: no Codex, no sign-in, nothing off this machine.
import { describe, it, expect, afterEach } from 'vitest'
import { createToolStandIn, type ToolStandInEvent } from './codex-tool-stand-in'

const RUN = 'ask-question-1'
const user = { type: 'message', role: 'user', content: [{ type: 'input_text', text: `p11 probe ${RUN}` }] }
const ownTool = { type: 'function', name: 'apply_patch' }
const toolSearch = { type: 'tool_search', execution: 'client' }
const asks = { type: 'namespace', name: 'message_user', tools: [{ type: 'function', name: 'request_user_input' }] }
/** The turn once Codex has sent back what its tool search found. */
const searched = (tools: unknown[]) => [user, { type: 'tool_search_call', call_id: 's1', arguments: {} }, { type: 'tool_search_output', call_id: 's1', tools }]

let standIn: ReturnType<typeof createToolStandIn> | null = null
afterEach(async () => { await standIn?.close(); standIn = null })

async function start(): Promise<{ events: ToolStandInEvent[]; post: (tools: unknown[], input: unknown[]) => Promise<string> }> {
  const events: ToolStandInEvent[] = []
  standIn = createToolStandIn({ [RUN]: { tool: 'request_user_input', args: {}, reply: 'p11 answered' } }, (e) => { events.push(e) })
  const port = await standIn.listen()
  const post = async (tools: unknown[], input: unknown[]): Promise<string> => {
    const res = await fetch(`http://127.0.0.1:${port}/v1/responses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-5.5', tools, input }) })
    return res.text()
  }
  return { events, post }
}

describe('the model stand-in of the real-Codex check', () => {
  it('a request that offers neither the tool nor a way to search for it, with no search result, is a side request', async () => {
    const { events, post } = await start()
    expect(await post([ownTool, toolSearch], [user])).toContain('"type":"tool_search_call"')
    expect(await post([ownTool], [user])).toContain('"text":"ok"')
    const call = await post([ownTool, toolSearch], searched([asks]))
    expect(call).toContain('"type":"function_call"')
    expect(call).toContain('request_user_input')
    expect(events).toEqual([
      { run: RUN, step: 'search', tool: 'request_user_input' },
      { run: RUN, step: 'other', tool: 'request_user_input', offered: ['apply_patch'] },
      { run: RUN, step: 'call', tool: 'request_user_input', namespace: 'message_user' },
    ])
  })

  it('a tool Codex searched for and did not find is still said', async () => {
    const { events, post } = await start()
    expect(await post([ownTool, toolSearch], searched([]))).toContain('p11 the tool was not offered')
    expect(events).toEqual([{ run: RUN, step: 'no-tool', tool: 'request_user_input', offered: ['apply_patch', 'tool_search'] }])
  })
})
