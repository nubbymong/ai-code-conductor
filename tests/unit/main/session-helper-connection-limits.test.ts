// The connection's side of the limits read (2.1.3-beta.42, PARI42 PR 8;
// docs/remote/helper-protocol.md section 15, "The limits read"), on an in-memory
// stream with a stand-in holder, as session-helper-connection-usage.test.ts reads
// the usage read: `limits` is acked when the holder offers it, after `usage`,
// last; readLimits sends exactly {t: 'limits.read', id, file} and resolves the
// reply as it came with its size, unread; on a connection that did not ack
// `limits` it rejects with nothing sent.
import { describe, it, expect, afterEach } from 'vitest'
import { FrameReader, encodeJsonFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { HELPER_LIMITS_CAP, HELPER_LIMITS_READ } from '../../../src/shared/helper-limits'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.5.0', started: 1765190000000, away: 120, attached: false, child: 'running', code: null,
}
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox', 'health', 'usage']
const REPLY = { t: 'limits.report', now: 1, copy: null, account: null }

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const open: HolderConnection[] = []
afterEach(() => { for (const c of open.splice(0)) c.close() })

async function connected(caps: string[]) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t === HELPER_LIMITS_READ) holder.write(encodeJsonFrame({ ...REPLY, re: m.id }))
    }
  })
  const hello = { proto: [1], helper: { version: '0.5.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000 })
  open.push(conn)
  for (let i = 0; i < 50 && sent.length === 0; i++) await tick(2)
  return { conn, sent }
}

describe('the limits read on a connection', () => {
  it('a holder that offers limits has it acked last, after usage', async () => {
    const c = await connected([...OFFERS, 'limits'])
    expect(c.conn.limits).toBe(true)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', 'usage', HELPER_LIMITS_CAP] })
  })

  it('readLimits sends the file and resolves the reply as it came, with its size', async () => {
    const c = await connected([...OFFERS, 'limits'])
    const got = await c.conn.readLimits('.claude.json')
    const read = c.sent.find((m) => m.t === HELPER_LIMITS_READ)!
    expect(Object.keys(read).sort()).toEqual(['file', 'id', 't'])
    expect(read.file).toBe('.claude.json')
    expect(got.reply).toEqual({ ...REPLY, re: read.id })
    expect(got.size).toBeGreaterThan(0)
  })

  it('a holder without the word is never asked, and its ack is as before', async () => {
    const c = await connected(OFFERS)
    expect(c.conn.limits).toBe(false)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', 'usage'] })
    await expect(c.conn.readLimits('.claude.json')).rejects.toThrow(/did not ack limits/)
    await tick(10)
    expect(c.sent.filter((m) => m.t === HELPER_LIMITS_READ)).toEqual([])
  })
})
