// A stand-in model on a loopback port for the real-Codex CI check of #855 and
// #857 (codex-real-cli-conformance.test.ts): Codex's Responses API, answering a
// turn whose user text names a run ("p11 probe <run>", as probe P11's stand-in
// reads it) with that run's scripted step, a tool call or a line of text. Every
// other request Codex makes gets "ok". No sign-in, no key, no request off the
// runner. A request's body is never kept: only the run, the step, the offered
// tool's name and the start of a tool's answer.
import http from 'node:http'

/** What a run's turn gets: a call of `tool` with `args`, and, once Codex sends
 *  its result back, `reply` after `delayMs`; or `reply` alone. A call is sent
 *  after CALL_DELAY_MS, as a real model takes its time: the prompt's own hook
 *  (async) has run by then, so the events are recorded in their order. A tool
 *  Codex holds back for its own search (from about 0.177, with a model that
 *  has it) is searched for first, as a real model does. */
export interface ScriptedStep {
  tool?: string
  args?: unknown
  /** Further calls of the same tool, with these arguments, in the same response. */
  also?: unknown[]
  reply: string
  delayMs?: number
  /** The reply is not sent before this settles: a turn held open at the model
   *  for as long as the caller says (#871, the update with a session at work).
   *  The stream is opened at once. */
  wait?: Promise<unknown>
}

export interface ToolStandInEvent {
  run: string | null
  step: 'search' | 'call' | 'no-tool' | 'answer' | 'reply' | 'other'
  tool?: string
  namespace?: string
  /** The names of the tools the request offered, when the one asked for is not among them. */
  offered?: string[]
  /** The start of a tool's result as Codex sent it back. */
  output?: string
}

const CALL_DELAY_MS = 1_500
const SSE = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' }
const RUN_RE = /p11 probe ([a-z]+-[a-z]+(?:-[a-z]+)?-\d{1,2})\b/

type Item = Record<string, unknown>

const textsOf = (item: Item): string[] => {
  const content = item.content
  if (typeof content === 'string') return [content]
  return Array.isArray(content) ? content.map((p: Item) => (typeof p?.text === 'string' ? p.text : '')) : []
}

/** The run the last user message that names one names, whether a tool's result
 *  came after it, and what Codex's tool search found after it (null: none yet). */
function turnOf(input: Item[]): { run: string; output: string | null; searched: Item[] | null } | null {
  for (let i = input.length - 1; i >= 0; i--) {
    if (input[i]?.role !== 'user') continue
    const run = textsOf(input[i]).map((t) => RUN_RE.exec(t)?.[1]).find((r) => r !== undefined)
    if (!run) continue
    const after = input.slice(i + 1)
    const result = after.find((x) => x?.type === 'function_call_output')
    const search = after.find((x) => x?.type === 'tool_search_output')
    return { run, output: result ? JSON.stringify(result.output).slice(0, 400) : null, searched: search && Array.isArray(search.tools) ? (search.tools as Item[]) : null }
  }
  return null
}

/** `name` among the request's tools: a function of its own, or one of a namespace's. */
function findTool(tools: Item[], name: string): { name: string; namespace?: string } | null {
  for (const t of tools) {
    if (t?.type === 'function' && t.name === name) return { name }
    if (t?.type === 'namespace' && Array.isArray(t.tools) && (t.tools as Item[]).some((x) => x?.name === name)) return { name, namespace: String(t.name) }
  }
  return null
}

const toolNames = (tools: Item[]): string[] => tools.flatMap((t) => (t?.type === 'namespace' && Array.isArray(t.tools)
  ? (t.tools as Item[]).map((x) => `${String(t.name)}.${String(x?.name)}`)
  : [String(t?.name ?? t?.type)]))

export function createToolStandIn(script: Readonly<Record<string, ScriptedStep>>, onEvent: (e: ToolStandInEvent) => void): { listen(): Promise<number>; close(): Promise<void> } {
  let n = 0
  const send = (res: http.ServerResponse, model: string, sent: Item | Item[]): void => {
    const items = Array.isArray(sent) ? sent : [sent]
    const id = `resp_p11_${++n}`
    let seq = 0
    const ev = (type: string, data: Item) => { res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`) }
    const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 11 }
    const response = (status: string, output: Item[]) => ({ id, object: 'response', created_at: Math.floor(Date.now() / 1000), status, model, output })
    if (!res.headersSent) res.writeHead(200, SSE)
    ev('response.created', { response: response('in_progress', []) })
    items.forEach((item, output_index) => {
      ev('response.output_item.added', { output_index, item })
      ev('response.output_item.done', { output_index, item })
    })
    // Codex fails a stream that closes without response.completed.
    ev('response.completed', { response: { ...response('completed', items), usage } })
    res.end()
  }
  const message = (text: string): Item => ({ id: `msg_p11_${n + 1}`, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] })

  const srv = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      if (req.method !== 'POST' || (req.url ?? '').split('?')[0] !== '/v1/responses') {
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { type: 'not_found_error', message: 'p11 probe: nothing here' } }))
        return
      }
      let body: Item = {}
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Item } catch { /* read as empty */ }
      const model = typeof body.model === 'string' ? body.model : 'p11-probe'
      const tools = Array.isArray(body.tools) ? (body.tools as Item[]) : []
      const turn = tools.length > 0 ? turnOf(Array.isArray(body.input) ? (body.input as Item[]) : []) : null
      const step = turn ? script[turn.run] : undefined
      if (!turn || !step) {
        onEvent({ run: turn?.run ?? null, step: 'other' })
        send(res, model, message('ok'))
        return
      }
      if (step.tool && turn.output === null) {
        const found = findTool(tools, step.tool) ?? findTool(turn.searched ?? [], step.tool)
        if (!found && turn.searched === null) {
          if (tools.some((t) => t?.type === 'tool_search')) {
            onEvent({ run: turn.run, step: 'search', tool: step.tool })
            send(res, model, { type: 'tool_search_call', call_id: `call_p11_search_${n + 1}`, status: 'completed', execution: 'client', arguments: { query: step.tool } })
            return
          }
          // Neither the tool nor a way to search for it, before any search
          // result: a request Codex makes beside the turn's own (0.179.0 sends
          // one that offers only apply_patch, before or after the call). It is
          // not the turn's answer; what it offered is kept for a failure.
          onEvent({ run: turn.run, step: 'other', tool: step.tool, offered: toolNames(tools) })
          send(res, model, message('ok'))
          return
        }
        if (!found) {
          onEvent({ run: turn.run, step: 'no-tool', tool: step.tool, offered: toolNames([...tools, ...(turn.searched ?? [])]) })
          send(res, model, message('p11 the tool was not offered'))
          return
        }
        onEvent({ run: turn.run, step: 'call', tool: found.name, ...(found.namespace ? { namespace: found.namespace } : {}) })
        const call = (args: unknown, more: string): Item => ({ type: 'function_call', id: `fc_p11_${n + 1}${more}`, call_id: `call_p11_${n + 1}${more}`, ...found, arguments: JSON.stringify(args ?? {}), status: 'completed' })
        setTimeout(() => send(res, model, [call(step.args, ''), ...(step.also ?? []).map((args, i) => call(args, `_${i + 2}`))]), CALL_DELAY_MS)
        return
      }
      onEvent({ run: turn.run, step: step.tool ? 'answer' : 'reply', ...(turn.output !== null ? { output: turn.output } : {}) })
      const reply = (): void => { setTimeout(() => send(res, model, message(step.reply)), step.delayMs ?? 0) }
      if (!step.wait) return reply()
      res.writeHead(200, SSE)
      res.flushHeaders()
      void step.wait.then(reply, reply)
    })
  })

  return {
    listen: () => new Promise((resolve, reject) => {
      srv.once('error', reject)
      srv.listen(0, '127.0.0.1', () => resolve((srv.address() as { port: number }).port))
    }),
    close: () => new Promise((resolve) => { srv.close(() => resolve()); srv.closeAllConnections() }),
  }
}
