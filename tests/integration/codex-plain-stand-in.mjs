// A stand-in model on a loopback port for the real-Codex tests
// (tests/e2e/codex-real-launch.spec.ts and tests/e2e/codex-rows.spec.ts):
// Codex's Responses API, answering a turn whose user text holds a test's prompt
// with the line that test waits for (the rows prompts with usage and, for two
// accounts, allowance figures of their own; the tools prompt through two tool
// searches), and every other request with "ok". No
// sign-in, no key, no request off the machine; a request's body is never
// written out.
//
//   node tests/integration/codex-plain-stand-in.mjs <url-file>
//
// listens on a free port of 127.0.0.1, writes its base URL (ending /v1) into
// <url-file>, prints one line per request (method, path, what it answered) and
// runs until it is ended. screen-tests.yml starts it that way, in a process of
// its own.
import http from 'node:http'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** What the launch test types, and what it waits to read (codex-real-launch.spec.ts). */
export const PROMPT = 'P310-PLAIN-67'
export const REPLY = 'Done: PLAIN 67'

const holdsPrompt = (input) => Array.isArray(input)
  && input.some((item) => item?.role === 'user' && JSON.stringify(item.content ?? '').includes(PROMPT))

/**
 * The rows test's prompts, `ROWS-<tag>` (codex-rows.spec.ts): each tag's answer
 * carries usage figures of its own, as [input, cached of it, output], so that a
 * turn counted for the wrong session or twice shows in the sums.
 */
export const ROW_USAGE = { A1: [1101, 101, 11], A2: [1202, 202, 12], B1: [2101, 301, 21], B2: [2202, 402, 22], B3: [2303, 503, 23], OWN: [3101, 501, 31] }

/**
 * The allowance reported with the answers of one account's prompts (tags A* and
 * B*), as [percent used of the 5-hour window, percent used of the weekly one]:
 * each account its own figures (codex-rows.spec.ts, row 21).
 */
export const ROW_ALLOWANCE = { A: [11, 31], B: [22, 42] }

/** Those figures as the response headers Codex reads its limits from. */
function allowanceHeaders(figures) {
  if (!figures) return {}
  const now = Math.floor(Date.now() / 1000)
  const [fiveHour, weekly] = figures
  return {
    'x-codex-primary-used-percent': String(fiveHour), 'x-codex-primary-window-minutes': '300', 'x-codex-primary-reset-at': String(now + 3 * 3600),
    'x-codex-secondary-used-percent': String(weekly), 'x-codex-secondary-window-minutes': '10080', 'x-codex-secondary-reset-at': String(now + 3 * 86400),
  }
}

/** The tag of the last user message that holds one (a history holds the earlier ones too), or null. */
function rowTag(input) {
  if (!Array.isArray(input)) return null
  for (let i = input.length - 1; i >= 0; i--) {
    if (input[i]?.role !== 'user') continue
    const tag = /ROWS-(A1|A2|B1|B2|B3|OWN|TOOLS)\b/.exec(JSON.stringify(input[i].content ?? ''))?.[1]
    if (tag) return tag
  }
  return null
}

/** The searches of the tools prompt, in the order they are asked. */
export const TOOL_SEARCHES = ['canvas', 'browser']

/**
 * The tools prompt (ROWS-TOOLS, row 48): searches of the CLI's own tool search,
 * one after the other in the same turn, then, when the CLI has sent what each
 * found, a message that names each search's tools as `<namespace>/<tool>`.
 */
function toolsTurn(body) {
  const input = body.input
  let at = input.length - 1
  while (at >= 0 && !(input[at]?.role === 'user' && JSON.stringify(input[at].content ?? '').includes('ROWS-TOOLS'))) at--
  const found = input.slice(at + 1).filter((x) => x?.type === 'tool_search_output')
  if (found.length >= TOOL_SEARCHES.length) {
    const names = (out) => (Array.isArray(out.tools) ? out.tools : []).flatMap((t) => (t?.type === 'namespace' && Array.isArray(t.tools) ? t.tools.map((x) => `${t.name}/${x?.name}`) : []))
    return { text: TOOL_SEARCHES.map((query, i) => `listed-${query}: ${names(found[i]).join(' ; ')} ; end`).join('\n') }
  }
  if (Array.isArray(body.tools) && body.tools.some((t) => t?.type === 'tool_search')) return { search: { query: TOOL_SEARCHES[found.length], limit: 40 } }
  return { text: 'no tool search was offered' }
}

const message = (text, n) => ({ id: `msg_plain_${n}`, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] })

/** One whole streamed response of one item. Codex fails a stream that closes without response.completed. */
function send(res, model, item, n, [input, cached, output] = [10, 0, 1], headers = {}) {
  const response = (status, output) => ({ id: `resp_plain_${n}`, object: 'response', created_at: Math.floor(Date.now() / 1000), status, model, output })
  const usage = { input_tokens: input, input_tokens_details: { cached_tokens: cached }, output_tokens: output, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: input + output }
  let seq = 0
  const event = (type, data) => { res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`) }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', ...headers })
  event('response.created', { response: response('in_progress', []) })
  event('response.output_item.added', { output_index: 0, item })
  event('response.output_item.done', { output_index: 0, item })
  event('response.completed', { response: { ...response('completed', [item]), usage } })
  res.end()
}

/** The stand-in, not yet listening. `say` gets one line per request. */
export function createPlainStandIn(say = () => {}) {
  let n = 0
  return http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0]
      if (req.method !== 'POST' || path !== '/v1/responses') {
        say(`${req.method} ${path}: nothing here`)
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { type: 'not_found_error', message: 'the stand-in model has nothing here' } }))
        return
      }
      let body = {}
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { /* read as empty */ }
      const model = typeof body?.model === 'string' ? body.model : 'stand-in'
      const tag = rowTag(body?.input)
      if (tag === 'TOOLS') {
        const turn = toolsTurn(body)
        n++
        say(`${req.method} ${path}: the tools prompt, ${turn.search ? 'a tool search asked' : turn.text}`)
        const item = turn.search ? { id: `ts_plain_${n}`, type: 'tool_search_call', call_id: `call_rows_search_${n}`, status: 'completed', execution: 'client', arguments: turn.search } : message(turn.text, n)
        send(res, model, item, n)
        return
      }
      if (tag) {
        say(`${req.method} ${path}: the rows prompt ${tag}, answered`)
        n++
        send(res, model, message(`Done: ROWS ${tag} (stand-in)`, n), n, ROW_USAGE[tag], allowanceHeaders(ROW_ALLOWANCE[tag[0]]))
        return
      }
      const prompted = holdsPrompt(body?.input)
      say(`${req.method} ${path}: ${prompted ? 'the prompt, answered' : 'another request, ok'}`)
      n++
      send(res, model, message(prompted ? `${REPLY} (stand-in)` : 'ok', n), n)
    })
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: node tests/integration/codex-plain-stand-in.mjs <url-file>')
    process.exit(2)
  }
  const server = createPlainStandIn((line) => console.log(line))
  server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/v1`
    writeFileSync(file, url)
    console.log(`the stand-in model listens at ${url}`)
  })
}
