// A stand-in model on a loopback port for the real-Claude-Code checks: the
// Messages API. A turn whose user text names a run ("qa <kind> <tag>") gets that
// run's scripted step (a command Claude Code asks permission for, background
// agents, a shell started in the background, or a line of its own); every other
// request gets "qa ok" or "ok". No sign-in, no key, no request off the runner.
// Shared by claude-question-attention.test.ts (#861), the update-keeps-sessions
// end-to-end check (#871) and claude-quit-held.test.ts.
import http from 'node:http'

type Block = Record<string, unknown>
const blocks = (c: unknown): Block[] => (typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? (c as Block[]) : [])
/** What the user's own PermissionRequest hook answers in such a run. */
const TURN_DOWN = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'qa: turned down by a hook' } } }

function reply(res: http.ServerResponse, id: number, body: Block, content: Block | Block[], stop: 'end_turn' | 'tool_use'): void {
  const list = Array.isArray(content) ? content : [content]
  const message = { id: `msg_qa_${id}`, type: 'message', role: 'assistant', model: body.model ?? 'qa', stop_sequence: null }
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ...message, content: list, stop_reason: stop, usage: { input_tokens: 10, output_tokens: 1 } }))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_qa_${id}` })
  const sse = (event: string, data: unknown): void => { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) } catch { /* closed */ } }
  sse('message_start', { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } })
  list.forEach((block, index) => {
    if (block.type === 'text') {
      sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
      sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } })
    } else {
      sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_qa_${id}_${index}`, name: block.name, input: {} } })
      sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    }
    sse('content_block_stop', { type: 'content_block_stop', index })
  })
  sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } })
  sse('message_stop', { type: 'message_stop' })
  res.end()
}

export interface MessagesStandIn {
  /** The server, not yet listening. */
  server: http.Server
  /** The "deny" runs whose refusal has reached the model: that turn is left
   *  unanswered, so it goes on while the case types. */
  refused: Set<string>
  /** Each request that made a turn, by the run it named. */
  seen: Array<{ run: string; kind: string }>
}

/** A command Claude Code asks permission for writes a file qa-<tag>.txt in the
 *  folder it runs in; a "slow" tag writes it only after `slowMs`. A "bg" run's
 *  tag ends in the seconds its background shell sleeps. */
export function createMessagesStandIn(o: { slowMs: number; plain?: string; onRequest?: (route: string, body: Block) => void }): MessagesStandIn {
  /** Each scripted call is made once: a later request that quotes a prompt gets text. */
  const called = new Set<string>()
  let requests = 0
  const refused = new Set<string>()
  const seen: Array<{ run: string; kind: string }> = []
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const route = (req.url ?? '').split('?')[0]
      if (route === '/qa-turn-down') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(TURN_DOWN)); return }
      if (route === '/v1/messages/count_tokens') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return }
      if (req.method !== 'POST' || route !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
      let body: Block = {}
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Block } catch { body = {} }
      o.onRequest?.(route, body)
      const answer = (content: Block | Block[], stop: 'end_turn' | 'tool_use'): void => reply(res, ++requests, body, content, stop)
      const say = (text: string): void => answer({ type: 'text', text }, 'end_turn')
      const tools = Array.isArray(body.tools) ? (body.tools as Array<{ name?: string }>).map((t) => String(t?.name ?? '')) : []
      if (body.stream !== true || tools.length === 0) return say(o.plain ?? 'ok')
      const msgs = Array.isArray(body.messages) ? (body.messages as Array<{ role?: string; content?: unknown }>) : []
      const last = blocks([...msgs].reverse().find((m) => m?.role === 'user')?.content)
      if (last.some((b) => b?.type === 'tool_result')) {
        const asked = msgs.filter((x) => x?.role === 'user').flatMap((x) => blocks(x.content)).map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n')
        const denied = /\bqa deny ([a-z0-9-]+)/.exec(asked)
        if (denied) { refused.add(denied[1]); return }
        return say('qa done')
      }
      const m = /\bqa (main|deny|subask|sub|two|say|bg) ([a-z0-9-]+)/.exec(last.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('\n'))
      if (!m || called.has(`${m[1]} ${m[2]}`)) return say('qa ok')
      called.add(`${m[1]} ${m[2]}`)
      seen.push({ run: m[2], kind: m[1] })
      // A run that only says something of its own, so that an answer can be told from another.
      if (m[1] === 'say') return say(`qa said ${m[2]}`)
      if (m[1] === 'bg') {
        const seconds = /\d+$/.exec(m[2])?.[0]
        if (!seconds || !tools.includes('Bash')) return say('qa no background shell')
        return answer({ type: 'tool_use', name: 'Bash', input: { command: `sleep ${seconds}`, description: 'qa background shell', run_in_background: true } }, 'tool_use')
      }
      if (m[1] === 'sub' || m[1] === 'two') {
        const name = ['Agent', 'Task'].find((t) => tools.includes(t))
        if (!name) return say('qa no agent tool')
        const agent = (tag: string): Block => ({ type: 'tool_use', name, input: { description: 'qa helper', prompt: `qa subask ${tag}`, subagent_type: 'general-purpose', run_in_background: true } })
        return answer(m[1] === 'sub' ? agent(m[2]) : [agent(`slow-${m[2]}a`), agent(`slow-${m[2]}b`)], 'tool_use')
      }
      // A command Claude Code asks permission for: it writes a file, a "slow" one
      // only after 20 s.
      const write = `require('fs').writeFileSync('qa-${m[2]}.txt','x')`
      const js = m[2].startsWith('slow') ? `setTimeout(()=>${write},${o.slowMs})` : write
      answer({ type: 'tool_use', name: 'Bash', input: { command: `node -e "${js}"`, description: 'qa writes a file' } }, 'tool_use')
    })
  })
  return { server, refused, seen }
}
