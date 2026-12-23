// The model stand-in holds a turn open (2.1.3-beta.42, #851 and #853; helper/probes/p11-model-stand-in.cjs):
// the conformance suite types into the real Codex while a turn of it runs, and this stand-in is what keeps
// the turn running. A Codex run named hold-<name> gets response.created and nothing until release(run), or
// release(run, a scripted call); stream-<name> gets the start of a reply first. Only the run's FIRST
// request is held, so the request Codex makes after a tool call, or with a steered message, is answered.
// Every other run is answered at once, as before.
// Red before the hold existed (no release, and every run was answered at once).
import { describe, it, expect, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require_ = createRequire(__filename)
type Call = { name: string; namespace?: string; arguments: string }
type Stand = {
  listen: () => Promise<number>
  close: () => Promise<void>
  release: (run: string, call?: 'command' | 'tool' | 'question' | 'plan' | 'goal') => boolean
  held: (run: string) => boolean
}
const { createModelStandIn, scriptedCall } = require_('../../../helper/probes/p11-model-stand-in.cjs') as {
  createModelStandIn: (o: { onEvent: (e: Record<string, unknown>) => void; keepUserTexts?: boolean }) => Stand
  scriptedCall: (body: unknown, kind: 'command' | 'tool' | 'question' | 'plan') => Call | null
}

const open: Stand[] = []
afterEach(async () => { await Promise.all(open.splice(0).map((s) => s.close())) })

async function start(keepUserTexts = false) {
  const events: Array<Record<string, unknown>> = []
  const stand = createModelStandIn({ onEvent: (e) => events.push(e), ...(keepUserTexts ? { keepUserTexts: true } : {}) })
  open.push(stand)
  const port = await stand.listen()
  return { stand, events, url: `http://127.0.0.1:${port}/v1/responses` }
}

const TOOLS = [
  { type: 'function', name: 'exec_command' },
  { type: 'function', name: 'request_user_input' },
  { type: 'function', name: 'update_plan' },
  { type: 'namespace', name: 'mcp__p11tool', tools: [{ type: 'function', name: 'p11_touch' }] },
]
const ask = (url: string, run: string, tools: unknown[] = TOOLS, more: unknown[] = []) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ model: 'p11', tools, input: [{ role: 'user', content: [{ type: 'input_text', text: `p11 probe ${run} go` }] }, ...more] }),
})

/** What has arrived of a response body, read for at most `ms`; `done` when the stream ended. */
function collect(res: Response) {
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let text = ''
  let done = false
  const read = async (): Promise<void> => {
    for (;;) {
      const r = await reader.read()
      if (r.done) { done = true; return }
      text += dec.decode(r.value, { stream: true })
    }
  }
  const finished = read()
  return { text: () => text, done: () => done, finished }
}
const until = async (ok: () => boolean, ms = 2_000) => {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const types = (text: string) => [...text.matchAll(/^event: (\S+)$/gm)].map((m) => m[1])

describe('the model stand-in holds a turn', () => {
  it('does not take a request that lists only apply_patch for the turn: it is answered, and the turn after it is held', async () => {
    // Codex 0.179.0 makes such a request beside its turn, and it can arrive first (run 51041524150).
    const { stand, url } = await start(true)
    const side = await ask(url, 'hold-side-1', [{ type: 'custom', name: 'apply_patch' }])
    expect(types(await side.text()).at(-1)).toBe('response.completed')
    expect(stand.held('hold-side-1')).toBe(false)
    const turn = collect(await ask(url, 'hold-side-1'))
    await until(() => turn.text().includes('response.created'))
    expect(stand.held('hold-side-1')).toBe(true)
    expect(stand.release('hold-side-1')).toBe(true)
    await turn.finished
  })

  it('answers a run it does not hold at once, as before', async () => {
    const { url, events } = await start()
    const res = await ask(url, 'say-hello-1')
    const body = await res.text()
    expect(types(body).at(-1)).toBe('response.completed')
    expect(body).toContain('p11 ok')
    expect(events.filter((e) => e.ev === 'reply-done')).toHaveLength(1)
  })

  it('gives a held run response.created and nothing more until release, then completes it', async () => {
    const { stand, url, events } = await start()
    const got = collect(await ask(url, 'hold-line-1'))
    await until(() => got.text().includes('response.created'))
    await new Promise((r) => setTimeout(r, 100))
    expect(types(got.text())).toEqual(['response.created'])
    expect(got.done()).toBe(false)
    expect(stand.held('hold-line-1')).toBe(true)
    expect(events.some((e) => e.ev === 'reply-done')).toBe(false)
    expect(stand.release('hold-line-1')).toBe(true)
    await got.finished
    expect(types(got.text()).at(-1)).toBe('response.completed')
    expect(got.text()).toContain('p11 ok')
    expect(stand.held('hold-line-1')).toBe(false)
    expect(stand.release('hold-line-1')).toBe(false)
    expect(events.filter((e) => e.ev === 'reply-done')).toHaveLength(1)
  })

  it('holds only the first request of a run: the one after it is answered', async () => {
    const { stand, url } = await start()
    const first = collect(await ask(url, 'hold-line-1'))
    await until(() => first.text().includes('response.created'))
    stand.release('hold-line-1')
    await first.finished
    const second = await (await ask(url, 'hold-line-1')).text()
    expect(types(second).at(-1)).toBe('response.completed')
  })

  it('gives a stream run the start of a reply, and holds it', async () => {
    const { stand, url } = await start()
    const got = collect(await ask(url, 'stream-line-1'))
    await until(() => got.text().includes('response.output_text.delta'))
    await new Promise((r) => setTimeout(r, 100))
    expect(got.done()).toBe(false)
    expect(types(got.text())).not.toContain('response.completed')
    stand.release('stream-line-1')
    await got.finished
    expect(types(got.text()).at(-1)).toBe('response.completed')
  })

  it('releases a held run with a scripted call of the tool the request offered', async () => {
    const { stand, url } = await start()
    const got = collect(await ask(url, 'hold-ask-1'))
    await until(() => got.text().includes('response.created'))
    expect(stand.release('hold-ask-1', 'command')).toBe(true)
    await got.finished
    expect(types(got.text()).at(-1)).toBe('response.completed')
    expect(got.text()).toContain('"type":"function_call"')
    expect(got.text()).toContain('"name":"exec_command"')
  })

  // 0.179.0 lists a tool search and not the question tool; its question is called in its namespace (run 51254143500).
  it('a question the request keeps behind a tool search is called in its namespace', async () => {
    const { stand, url } = await start()
    const got = collect(await ask(url, 'hold-ask-3', [{ type: 'function', name: 'exec_command' }, { type: 'tool_search' }]))
    await until(() => got.text().includes('response.created'))
    expect(stand.release('hold-ask-3', 'question')).toBe(true)
    await got.finished
    expect(got.text()).toContain('"name":"request_user_input"')
    expect(got.text()).toContain('"namespace":"message_user"')
  })

  it('a call the request did not offer releases nothing', async () => {
    const { stand, url } = await start()
    const got = collect(await ask(url, 'hold-ask-2', [{ type: 'function', name: 'exec_command' }]))
    await until(() => got.text().includes('response.created'))
    expect(stand.release('hold-ask-2', 'question')).toBe(false)
    expect(stand.held('hold-ask-2')).toBe(true)
    expect(stand.release('hold-ask-2')).toBe(true)
    await got.finished
  })

  it('names each call by the tool the request lists, a namespaced one with its namespace', () => {
    const body = { tools: TOOLS }
    expect(scriptedCall(body, 'command')).toMatchObject({ name: 'exec_command' })
    expect(JSON.parse(scriptedCall(body, 'command')!.arguments).cmd).toContain('p11-ran.txt')
    // Codex refuses the approval policy that asked before every command, so the command asks to leave the sandbox, which the
    // on-request policy puts to the user.
    for (const name of ['exec_command', 'shell_command', 'shell']) {
      const args = JSON.parse(scriptedCall({ tools: [{ type: 'function', name }] }, 'command')!.arguments)
      expect({ sandbox_permissions: args.sandbox_permissions, asked: typeof args.justification }, name).toEqual({ sandbox_permissions: 'require_escalated', asked: 'string' })
    }
    expect(scriptedCall({ tools: [{ type: 'function', name: 'shell_command' }] }, 'command')!.arguments).toContain('p11-ran.txt')
    expect(scriptedCall(body, 'tool')).toEqual({ name: 'p11_touch', namespace: 'mcp__p11tool', arguments: '{}' })
    expect(scriptedCall({ tools: [{ type: 'function', name: 'mcp__p11tool__p11_touch' }] }, 'tool')).toEqual({ name: 'mcp__p11tool__p11_touch', arguments: '{}' })
    const q = JSON.parse(scriptedCall(body, 'question')!.arguments)
    expect(q.questions).toHaveLength(1)
    expect(q.questions[0].options.length).toBeGreaterThan(1)
    expect(scriptedCall(body, 'plan')).toMatchObject({ name: 'update_plan' })
    const without = scriptedCall({ tools: [{ type: 'function', name: 'exec_command' }] }, 'plan')!
    expect({ name: without.name, args: JSON.parse(without.arguments) }).toEqual({ name: 'exec_command', args: { cmd: 'echo p11' } })
    expect(scriptedCall({ tools: [] }, 'command')).toBeNull()
    // Codex keeps a tool server's tools behind its tool search: the call names the server's namespace then.
    expect(scriptedCall({ tools: [{ type: 'tool_search' }] }, 'tool')).toEqual({ name: 'p11_touch', namespace: 'mcp__p11tool', arguments: '{}' })
    expect(scriptedCall({ tools: [{ type: 'function', name: 'exec_command' }] }, 'tool')).toBeNull()
  })

  it('keeps the user texts whole only when asked', async () => {
    const long = `p11 probe say-long-1 ${'x'.repeat(2_000)}`
    for (const keep of [false, true]) {
      const { url, events } = await start(keep)
      await (await ask(url, 'say-long-1', TOOLS, [{ role: 'user', content: [{ type: 'input_text', text: long }] }])).text()
      const request = events.find((e) => e.ev === 'request')!
      if (keep) expect((request.userTexts as string[]).includes(long)).toBe(true)
      else expect(request.userTexts).toBeUndefined()
    }
  })
})

describe('what a request says of its tools and of the calls it answers', () => {
  it('lists the tools by name and the calls whose output it carries, so a test can tell an answered question from a second request', async () => {
    const { events, url } = await start(true)
    await (await ask(url, 'say-outputs-1', TOOLS, [{ type: 'function_call_output', call_id: 'call_p11_7', output: 'done' }])).text()
    await (await ask(url, 'say-outputs-2', [{ type: 'tool_search' }])).text()
    const [first, second] = events.filter((e) => e.ev === 'request')
    expect(first.toolNames).toEqual(['exec_command', 'request_user_input', 'update_plan', 'mcp__p11tool:p11_touch'])
    expect(first.callOutputs).toEqual(['call_p11_7'])
    expect(second.callOutputs).toEqual([])
    expect(second.toolNames).toEqual(['tool_search'])
  })
})

// #880: gpt-6 models send their tools in an `additional_tools` input item (Codex's "responses lite"), with none at the top.
describe('a request that carries its tools in its input', () => {
  const lite = (url: string, run: string) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'p11', input: [
      { type: 'additional_tools', role: 'developer', tools: [...TOOLS, { type: 'function', name: 'create_goal' }] },
      { role: 'user', content: [{ type: 'input_text', text: `p11 probe ${run} go` }] },
    ] }),
  })

  it('is a turn: listed by name, held, and released with a call of one of them (create_goal included)', async () => {
    const { stand, url, events } = await start(true)
    const turn = collect(await lite(url, 'hold-lite-1'))
    await until(() => turn.text().includes('response.created'))
    expect(stand.held('hold-lite-1')).toBe(true)
    const request = events.find((e) => e.ev === 'request')!
    expect(request.kind).toBe('turn')
    expect(request.toolNames).toEqual(['exec_command', 'request_user_input', 'update_plan', 'mcp__p11tool:p11_touch', 'create_goal'])
    expect(stand.release('hold-lite-1', 'goal')).toBe(true)
    await turn.finished
    const done = turn.text().split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)) as { type: string; item?: { type: string; name?: string; arguments?: string } })
      .find((d) => d.type === 'response.output_item.done' && d.item?.type === 'function_call')
    expect(done?.item?.name).toBe('create_goal')
    expect(JSON.parse(done!.item!.arguments!)).toEqual({ objective: 'p11 keep the notes short' })
  })
})

// #880: a code-mode model of Codex 0.179.0 (gpt-6.3-astra) lists no create_goal: its tools are nested in
// functions:exec under their namespace, so the call is JavaScript that exec runs.
describe('a goal in a request that lists code mode\'s exec and no create_goal', () => {
  /** The tools Codex 0.179.0 sent with a held turn of a resumed conversation, which keeps the goal tools (run
   *  51269280640): two `functions` namespaces, the second's exec naming them. */
  const RECORDED = JSON.parse(readFileSync(require_.resolve('../../fixtures/codex/goal-request-tools-0.179.0.json'), 'utf8')) as unknown[]
  const codeMode = (url: string, run: string, tools: unknown[] = RECORDED) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'p11', input: [{ type: 'additional_tools', role: 'developer', tools }, { role: 'user', content: [{ type: 'input_text', text: `p11 probe ${run} go` }] }] }),
  })
  const item = (text: string) => text.split('\n').filter((l) => l.startsWith('data: '))
    .map((l) => JSON.parse(l.slice(6)) as { type: string; item?: { type: string; name?: string; namespace?: string; input?: string; call_id?: string } })
    .find((d) => d.type === 'response.output_item.done')?.item

  it('is released with a call of exec that sets a goal through the goals tools', async () => {
    const { stand, url, events } = await start(true)
    const turn = collect(await codeMode(url, 'hold-goal-9'))
    await until(() => turn.text().includes('response.created'))
    expect((events.find((e) => e.ev === 'request')!.toolNames as string[]).filter((n) => n.endsWith('create_goal')), 'the recorded request lists no create_goal').toEqual([])
    expect(events.find((e) => e.ev === 'request')!.toolsSent, 'a goal run keeps the tools it was sent').toEqual(RECORDED)
    expect(stand.release('hold-goal-9', 'goal')).toBe(true)
    await turn.finished
    expect(item(turn.text())).toMatchObject({ type: 'custom_tool_call', name: 'exec', namespace: 'functions' })
    expect(item(turn.text())!.input).toContain('await tools.goals__create_goal({"objective":"p11 keep the notes short"})')
  })

  // A new conversation of 0.179.0 with a Persistent model listed has the goal feature off: its exec names no goal tool.
  it('is not released with a goal where no exec names the goal tool', async () => {
    const without = RECORDED.filter((t) => !JSON.stringify(t).includes('goals__create_goal'))
    expect(JSON.stringify(without)).toContain('"exec"')
    const { stand, url, events } = await start(true)
    const turn = collect(await codeMode(url, 'hold-goal-8', without))
    await until(() => turn.text().includes('response.created'))
    expect(events.length).toBeGreaterThan(0)
    expect(stand.release('hold-goal-8', 'goal')).toBe(false)
    expect(stand.release('hold-goal-8')).toBe(true)
    await turn.finished
  })

  // Codex 0.180.0 keeps exec's declaration as it was and adds a tool that comes later to the conversation,
  // as a developer message holding the entry (codex-rs/core top_level_tools.rs, rust-v0.180.0, read).
  const added = (name: string) => ({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: `## Namespace: functions\n### \`${name}\`\nSets a goal.\n` }] })
  const withAdded = (url: string, run: string, extra: unknown) => {
    const tools = RECORDED.filter((t) => !JSON.stringify(t).includes('goals__create_goal'))
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'p11', input: [{ type: 'additional_tools', role: 'developer', tools }, extra, { role: 'user', content: [{ type: 'input_text', text: `p11 probe ${run} go` }] }] }),
    })
  }

  it('is released with a goal where the goal tool was added to the conversation and no exec names it', async () => {
    const { stand, url, events } = await start(true)
    const turn = collect(await withAdded(url, 'hold-goal-7', added('goals__create_goal')))
    await until(() => turn.text().includes('response.created'))
    expect(events.find((e) => e.ev === 'request')!.toolUpdates, 'a goal run keeps what was added').toHaveLength(1)
    expect(stand.release('hold-goal-7', 'goal')).toBe(true)
    await turn.finished
    expect(item(turn.text())).toMatchObject({ type: 'custom_tool_call', name: 'exec', namespace: 'functions' })
    expect(item(turn.text())!.input).toContain('await tools.goals__create_goal(')
  })

  it('takes only a developer message that adds that very tool', async () => {
    const { stand, url } = await start(true)
    const developer = (text: string) => ({ type: 'message', role: 'developer', content: [{ type: 'input_text', text }] })
    const others = [
      added('goals__get_goal'), developer('Use goals__create_goal when asked.'), { ...added('goals__create_goal'), role: 'user' },
      // Each rule on its own: a mere mention under the heading, and the tool's own entry with no such heading.
      developer('## Namespace: functions\nUse goals__create_goal when asked.\n'), developer('### `goals__create_goal`\nSets a goal.\n'),
    ]
    for (const [n, extra] of others.entries()) {
      const turn = collect(await withAdded(url, `hold-goal-${n + 1}`, extra))
      await until(() => turn.text().includes('response.created'))
      expect(stand.release(`hold-goal-${n + 1}`, 'goal'), `case ${n}`).toBe(false)
      expect(stand.release(`hold-goal-${n + 1}`)).toBe(true)
      await turn.finished
    }
  })

  it('keeps no tools for another run, and is not released where no tool can set a goal', async () => {
    const { stand, url, events } = await start(true)
    const turn = collect(await codeMode(url, 'hold-plain-9', [{ type: 'function', name: 'exec_command' }]))
    await until(() => turn.text().includes('response.created'))
    expect(events.find((e) => e.ev === 'request')!.toolsSent).toBeUndefined()
    expect(stand.release('hold-plain-9', 'goal')).toBe(false)
    expect(stand.release('hold-plain-9')).toBe(true)
    await turn.finished
  })
})
