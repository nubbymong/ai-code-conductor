// The connection's side of the holder's report (2.1.3-beta.32, plan v3.3 lane
// L17 step L17.2; docs/remote/helper-protocol.md section 15,
// "The holder's report"), on an in-memory stream with a stand-in holder, as
// session-helper-connection-sudo.test.ts reads the sudo asks:
//  - `health` is acked when the holder offers it (helper 0.3.0), last, on
//    every connection: it allows one read-only request and nothing else; a
//    holder that does not offer it gets the ack it got before;
//  - readHealth sends exactly {t: 'health.read', id} and resolves the reply
//    as it came with its size, unread (the collector reads it strictly); on a
//    connection that did not ack `health` it rejects with nothing sent, since
//    an older holder would answer `unknown-type` and close the connection;
//  - every open connection is listed (openHolderLinks) with its machine and
//    its holder, from its ack to its close.
import { describe, it, expect, afterEach } from 'vitest'
import { FrameReader, encodeJsonFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection, openHolderLinks } from '../../../src/main/session-helper/connection'
import { HELPER_STATUS_CAP, HELPER_STATUS_READ } from '../../../src/shared/helper-status'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.3.0', started: 1765190000000, away: 120, attached: false, child: 'running', code: null,
}
const BEFORE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox']
const OFFERS = [...BEFORE, 'health']
const REPORT = { t: 'health.report', version: '0.3.0', up: 185, started: 1765190000000, held: 1, cpu: 7, mem: 4329472, errors: 1, history: { cpu: [12, null, 7], mem: [4321280, null, 4325376] } }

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
 *  `health.read` with REPORT under the read's id. */
async function connected(caps: string[], machine?: string) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t === HELPER_STATUS_READ) holder.write(encodeJsonFrame({ ...REPORT, re: m.id }))
    }
  })
  const hello = { proto: [1], helper: { version: '0.3.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000, ...(machine !== undefined ? { machine } : {}) })
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  return { conn, sent }
}

describe('the connection keeps the processors its holder\'s hello names', () => {
  it('named: kept; not named (an earlier helper): null', async () => {
    const [app, holder] = duplexPair()
    const hello = { proto: [1], helper: { version: '0.7.1' }, os: 'linux', arch: 'x86_64', cpus: 16, caps: OFFERS, session: { sid: SID, state: 'live' } }
    holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
    const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000 })
    open.push(conn)
    expect(conn.cpus).toBe(16)
    expect((await connected(OFFERS)).conn.cpus).toBeNull()
  })
})

describe('the connection acks health whenever the holder offers it', () => {
  it('offered: acked last, after the caps it acked before, with nothing asked for it', async () => {
    const c = await connected(OFFERS)
    expect(HELPER_STATUS_CAP).toBe('health')
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', HELPER_STATUS_CAP] })
    expect(c.conn.health).toBe(true)
  })

  it('beside the caps a connection asks for: still last', async () => {
    const [app, holder] = duplexPair()
    const sent: Json[] = []
    const reader = new FrameReader('app_to_helper')
    holder.on('data', (chunk: Buffer) => { for (const f of reader.push(chunk)) if (f.kind === 0) sent.push(f.json as Json) })
    const hello = { proto: [1], helper: { version: '0.3.0' }, os: 'linux', arch: 'x86_64', caps: OFFERS, session: { sid: SID, state: 'live' } }
    holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
    const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000, status: true, inbox: true })
    open.push(conn)
    await until(() => sent.length >= 1, 'the hello.ack')
    expect(sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'status', 'inbox', 'health'] })
  })

  it('not offered (a helper before 0.3.0): the ack is as before, and readHealth sends nothing', async () => {
    const c = await connected(BEFORE)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] })
    expect(c.conn.health).toBe(false)
    await expect(c.conn.readHealth()).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(30)
    expect(c.sent).toHaveLength(1)
    expect(c.conn.isClosed).toBe(false)
  })
})

describe('readHealth', () => {
  it('sends exactly {t, id} and resolves the reply as it came, with its size', async () => {
    const c = await connected(OFFERS)
    const got = await c.conn.readHealth()
    expect(c.sent[1]).toEqual({ t: 'health.read', id: c.sent[1].id })
    expect(Object.keys(c.sent[1]).sort()).toEqual(['id', 't'])
    expect(typeof c.sent[1].id).toBe('number')
    expect(got.reply).toEqual({ ...REPORT, re: c.sent[1].id })
    // The frame's JSON as it came: what the contract bounds (4096 bytes).
    expect(got.size).toBe(Buffer.byteLength(JSON.stringify({ ...REPORT, re: c.sent[1].id })))
  })

  it('a closed connection rejects with io', async () => {
    const c = await connected(OFFERS)
    c.conn.close()
    await expect(c.conn.readHealth()).rejects.toMatchObject({ code: 'io' })
  })
})

describe('openHolderLinks lists each connection from its ack to its close', () => {
  it('this computer\'s with no machine, an added machine\'s with its id, each with its holder', async () => {
    const local = await connected(OFFERS)
    const remote = await connected(BEFORE, 'dev-0123456789abcdef')
    const links = openHolderLinks()
    expect(links).toContain(local.conn)
    expect(links).toContain(remote.conn)
    expect(local.conn.machine).toBeNull()
    expect(remote.conn.machine).toBe('dev-0123456789abcdef')
    expect(local.conn.holder).toEqual({ session: SID, started: RECORD.started })
    remote.conn.close()
    expect(openHolderLinks()).not.toContain(remote.conn)
    expect(openHolderLinks()).toContain(local.conn)
    local.conn.close()
    expect(openHolderLinks()).not.toContain(local.conn)
  })

  it('a connection whose stream ends goes from the list', async () => {
    const c = await connected(OFFERS)
    expect(openHolderLinks()).toContain(c.conn)
    ;(c.conn as unknown as { stream: { destroy: () => void } }).stream.destroy()
    await until(() => c.conn.isClosed, 'the close')
    expect(openHolderLinks()).not.toContain(c.conn)
  })
})
