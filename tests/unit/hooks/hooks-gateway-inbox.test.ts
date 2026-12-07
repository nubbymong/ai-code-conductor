// The hooks gateway's reply that carries a tab's canvas decisions
// (2.1.3-beta.31, planning #536; plan section 3.4, the gateway's route),
// over real loopback HTTP: built after the request is authenticated and
// before the event is passed on; only the main agent's Stop or prompt; and
// handed only when the request's socket was still open once it was written.
import { describe, it, expect, afterEach } from 'vitest'
import http from 'node:http'
import { HooksGateway, INBOX_REPLY_WAIT_MS, type HookReply, type HookReplySource } from '../../../src/main/hooks/hooks-gateway'

function post(port: number, sid: string, token: string, body: object): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body)
    const req = http.request(
      { host: '127.0.0.1', port, path: `/hook/${sid}`, method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-ccc-hook-token': token } },
      (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode ?? 0, body: b })) },
    )
    req.on('error', reject)
    req.end(data)
  })
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

const REPLY: HookReply = { keys: ['c0:R1'], body: { decision: 'block', reason: 'Review #1 - 1 note · canvas_review R1' } }

/** A reply source that answers `reply` for the first ask, recording the order
 *  of what happened. */
function source(order: string[], reply: () => HookReply | null | Promise<HookReply | null> = () => REPLY) {
  const written: Array<[string, string[], boolean]> = []
  const asked: Array<[string, string, string | undefined]> = []
  const s: HookReplySource = {
    reply: (sid, event, agentId) => { order.push(`reply ${event}`); asked.push([sid, event, agentId]); return reply() },
    written: (sid, keys, delivered) => { order.push(`written ${delivered}`); written.push([sid, [...keys], delivered]) },
  }
  return { s, written, asked }
}

describe('the gateway reply that carries a tab\'s decisions', () => {
  let gw: HooksGateway
  afterEach(async () => { await gw?.stop() })

  it("the main agent's Stop: the reply is built before the event is passed on, and handed once written", async () => {
    const order: string[] = []
    const src = source(order)
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    expect(gw.answersWithReplies()).toBe(true)
    gw.subscribe((e) => { order.push(`event ${e.event}`) })
    const { port } = await gw.start()
    const secret = gw.registerSession('s1')
    const res = await post(port!, 's1', secret, { session_id: 'x', hook_event_name: 'Stop' })
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual(REPLY.body)
    await tick(30)
    expect(src.written).toEqual([['s1', ['c0:R1'], true]])
    expect(order.indexOf('reply Stop')).toBeLessThan(order.indexOf('event Stop'))
    expect(order.filter((o) => o.startsWith('written'))).toHaveLength(1)
  })

  it('a prompt is asked too; a subagent\'s Stop and every other event are not, and are answered {}', async () => {
    const order: string[] = []
    const src = source(order)
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    const { port } = await gw.start()
    const secret = gw.registerSession('s2')
    const p = await post(port!, 's2', secret, { hook_event_name: 'UserPromptSubmit', prompt: 'hi' })
    expect(JSON.parse(p.body)).toEqual(REPLY.body)
    for (const body of [
      { hook_event_name: 'Stop', agent_id: 'agent-1' },
      { hook_event_name: 'SubagentStop' },
      { hook_event_name: 'PostToolUse', tool_name: 'Read' },
    ]) {
      const r = await post(port!, 's2', secret, body)
      expect(r.status, JSON.stringify(body)).toBe(200)
      expect(r.body, JSON.stringify(body)).toBe('{}')
    }
    expect(src.asked).toEqual([['s2', 'UserPromptSubmit', undefined]])
  })

  it('no reply from the record (nothing to carry): answered {} and nothing is told', async () => {
    const order: string[] = []
    const src = source(order, () => null)
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    const { port } = await gw.start()
    const secret = gw.registerSession('s3')
    const r = await post(port!, 's3', secret, { hook_event_name: 'Stop' })
    expect(r.body).toBe('{}')
    await tick(20)
    expect(src.written).toEqual([])
  })

  it('a wrong token is refused before any reply is asked for', async () => {
    const order: string[] = []
    const src = source(order)
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    const { port } = await gw.start()
    gw.registerSession('s4')
    const r = await post(port!, 's4', 'WRONG', { hook_event_name: 'Stop' })
    expect(r.status).toBe(404)
    expect(src.asked).toEqual([])
    expect(src.written).toEqual([])
  })

  it('a socket that closed before the reply was written: not handed', async () => {
    const order: string[] = []
    let release: () => void = () => {}
    const src = source(order, () => new Promise<HookReply>((r) => { release = () => r(REPLY) }))
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    const { port } = await gw.start()
    const secret = gw.registerSession('s5')
    const data = JSON.stringify({ hook_event_name: 'Stop' })
    const req = http.request({ host: '127.0.0.1', port: port!, path: '/hook/s5', method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-ccc-hook-token': secret } })
    req.on('error', () => {})
    req.end(data)
    const until = Date.now() + 2000
    while (src.asked.length === 0 && Date.now() < until) await tick(5)
    expect(src.asked).toHaveLength(1)
    req.destroy()
    await tick(50)
    release()
    const end = Date.now() + 2000
    while (src.written.length === 0 && Date.now() < end) await tick(5)
    expect(src.written).toEqual([['s5', ['c0:R1'], false]])
  })

  it(`a record that does not answer within ${INBOX_REPLY_WAIT_MS} ms: answered {}, and what it carries goes back once it comes`, async () => {
    const order: string[] = []
    let release: () => void = () => {}
    const src = source(order, () => new Promise<HookReply>((r) => { release = () => r(REPLY) }))
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0, replies: src.s })
    const { port } = await gw.start()
    const secret = gw.registerSession('s6')
    const res = await post(port!, 's6', secret, { hook_event_name: 'Stop' })
    expect(res.body).toBe('{}')
    expect(src.written).toEqual([])
    release()
    await tick(20)
    expect(src.written).toEqual([['s6', ['c0:R1'], false]])
  }, 10_000)

  it('with no reply source every event is answered {}, as before; one set later is used', async () => {
    gw = new HooksGateway({ emit: () => {}, defaultPort: 0 })
    expect(gw.answersWithReplies()).toBe(false)
    const { port } = await gw.start()
    const secret = gw.registerSession('s7')
    expect((await post(port!, 's7', secret, { hook_event_name: 'Stop' })).body).toBe('{}')
    const src = source([])
    gw.setReplySource(src.s)
    expect(JSON.parse((await post(port!, 's7', secret, { hook_event_name: 'Stop' })).body)).toEqual(REPLY.body)
    gw.setReplySource(null)
    expect((await post(port!, 's7', secret, { hook_event_name: 'Stop' })).body).toBe('{}')
  })
})
