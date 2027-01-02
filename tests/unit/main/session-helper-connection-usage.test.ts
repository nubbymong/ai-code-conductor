// The connection's side of the usage read (2.1.3-beta.36, lane SVB;
// docs/remote/helper-protocol.md section 15, "The usage read"), on an
// in-memory stream with a stand-in holder, as
// session-helper-connection-health.test.ts reads the holder's report:
//  - `usage` is acked when the holder offers it (helper 0.4.0), after
//    `health`, last, on every connection: it allows one read-only request
//    and nothing else; a holder that does not offer it gets the ack it got
//    before;
//  - readUsage sends exactly {t: 'usage.read', id} and resolves the reply as
//    it came with its size, unread (helper-usage.ts reads it strictly); on a
//    connection that did not ack `usage` it rejects with nothing sent, since
//    an older holder would answer `unknown-type` and close the connection.
import { describe, it, expect, afterEach } from 'vitest'
import { FrameReader, encodeJsonFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { HELPER_USAGE_CAP, HELPER_USAGE_READ } from '../../../src/shared/helper-usage'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.4.0', started: 1765190000000, away: 120, attached: false, child: 'running', code: null,
}
const BEFORE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox', 'health']
const OFFERS = [...BEFORE, 'usage']
const REPORT = { t: 'usage.report', at: 61250, own: { cpu_us: 1250000, rss: 4329472 }, session: { cpu_us: 84600000, rss: 512753664, procs: 3 } }

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = performance.now() + ms
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

const open: HolderConnection[] = []
afterEach(() => { for (const c of open.splice(0)) c.close() })

/** A connection to a stand-in holder offering `caps`; it answers each
 *  `usage.read` with REPORT under the read's id. */
async function connected(caps: string[], opts: { status?: boolean } = {}) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t === HELPER_USAGE_READ) holder.write(encodeJsonFrame({ t: REPORT.t, re: m.id, at: REPORT.at, own: REPORT.own, session: REPORT.session }))
    }
  })
  const hello = { proto: [1], helper: { version: '0.4.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000, ...opts })
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  return { conn, sent }
}

describe('the connection acks usage whenever the holder offers it', () => {
  it('offered: acked last, after health, with nothing asked for it', async () => {
    const c = await connected(OFFERS)
    expect(HELPER_USAGE_CAP).toBe('usage')
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', HELPER_USAGE_CAP] })
    expect(c.conn.usage).toBe(true)
    expect(c.conn.health).toBe(true)
  })

  it('beside the caps a connection asks for: still last', async () => {
    const c = await connected(OFFERS, { status: true })
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'status', 'health', 'usage'] })
  })

  it('not offered (a helper before 0.4.0): the ack is as before, and readUsage sends nothing', async () => {
    const c = await connected(BEFORE)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health'] })
    expect(c.conn.usage).toBe(false)
    await expect(c.conn.readUsage()).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(30)
    expect(c.sent).toHaveLength(1)
    expect(c.conn.isClosed).toBe(false)
  })
})

describe('readUsage', () => {
  it('sends exactly {t, id} and resolves the reply as it came, with its size', async () => {
    const c = await connected(OFFERS)
    const got = await c.conn.readUsage()
    expect(c.sent[1]).toEqual({ t: 'usage.read', id: c.sent[1].id })
    expect(Object.keys(c.sent[1]).sort()).toEqual(['id', 't'])
    expect(typeof c.sent[1].id).toBe('number')
    const answer = { t: REPORT.t, re: c.sent[1].id, at: REPORT.at, own: REPORT.own, session: REPORT.session }
    expect(got.reply).toEqual(answer)
    // The frame's JSON as it came: what the contract bounds (512 bytes).
    expect(got.size).toBe(Buffer.byteLength(JSON.stringify(answer)))
  })

  it('a closed connection rejects with io', async () => {
    const c = await connected(OFFERS)
    c.conn.close()
    await expect(c.conn.readUsage()).rejects.toMatchObject({ code: 'io' })
  })
})
