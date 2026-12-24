// The connection's side of the tool events port (2.1.3-beta.43, ADR-061;
// docs/remote/helper-protocol.md section 15, "The tool events port"), on an
// in-memory stream with a stand-in holder:
//  - `hook-http` is acked only by a connection asked for it (a held session on
//    this computer whose assistant posts its tool events), and only when the
//    holder offers it (helper 0.6.0): last, after `limits`;
//  - hookListen sends exactly {t: 'hook.listen', id} and resolves the port and
//    the token of a reply read strictly; on a connection that did not ack it,
//    it rejects with nothing sent (the type is one the holder would not allow);
//  - it waits 1 s at most: a launch goes on without the port.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { FrameReader, encodeJsonFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection, HOOK_LISTEN_WAIT_MS } from '../../../src/main/session-helper/connection'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.6.0', started: 1765190000000, away: 120, attached: false, child: 'waiting', code: null,
}
const BEFORE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox', 'health', 'usage', 'limits']
const OFFERS = [...BEFORE, 'hook-http']
const PORT = 49152
const TOKEN = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = performance.now() + ms
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

const open: HolderConnection[] = []
afterEach(() => { vi.useRealTimers(); for (const c of open.splice(0)) c.close() })

/** A connection to a stand-in holder offering `caps`; `answer` says what it
 *  replies to a `hook.listen` (null: nothing). */
async function connected(caps: string[], opts: { hookHttp?: boolean; hooks?: boolean } = {}, answer: (id: unknown) => Json | null = (id) => ({ t: 'hook.listening', re: id, port: PORT, token: TOKEN })) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t === 'hook.listen') { const reply = answer(m.id); if (reply) holder.write(encodeJsonFrame(reply as Json & { t: string })) }
    }
  })
  const hello = { proto: [1], helper: { version: '0.6.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'new' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000, ...opts })
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  return { conn, sent }
}

describe('the connection acks hook-http only when it is asked to and the holder offers it', () => {
  it('asked and offered: acked last, after limits', async () => {
    const c = await connected(OFFERS, { hookHttp: true, hooks: true })
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hooks', 'health', 'usage', 'limits', 'hook-http'] })
    expect(c.conn.hookHttp).toBe(true)
  })

  it('not asked: the ack is as before, and hookListen sends nothing', async () => {
    const c = await connected(OFFERS, { hooks: true })
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hooks', 'health', 'usage', 'limits'] })
    expect(c.conn.hookHttp).toBe(false)
    await expect(c.conn.hookListen()).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(30)
    expect(c.sent).toHaveLength(1)
  })

  it('not offered (a helper before 0.6.0): the ack is as before, and hookListen sends nothing', async () => {
    const c = await connected(BEFORE, { hookHttp: true })
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', 'usage', 'limits'] })
    expect(c.conn.hookHttp).toBe(false)
    await expect(c.conn.hookListen()).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(30)
    expect(c.sent).toHaveLength(1)
    expect(c.conn.isClosed).toBe(false)
  })
})

describe('hookListen', () => {
  it('sends hook.listen with its id alone and resolves the port and the token', async () => {
    const c = await connected(OFFERS, { hookHttp: true })
    await expect(c.conn.hookListen()).resolves.toEqual({ port: PORT, token: TOKEN })
    expect(Object.keys(c.sent[1]).sort()).toEqual(['id', 't'])
    expect(c.sent[1].t).toBe('hook.listen')
  })

  it('refuses a reply that does not read, and says neither the token nor the port', async () => {
    for (const bad of [{ port: 0 }, { port: 70_000 }, { token: TOKEN.slice(2) }, { extra: true }]) {
      const c = await connected(OFFERS, { hookHttp: true }, (id) => ({ t: 'hook.listening', re: id, port: PORT, token: TOKEN, ...bad }))
      const err = await c.conn.hookListen().then(() => null, (e: Error & { code?: string }) => e)
      expect(err?.code, JSON.stringify(Object.keys(bad))).toBe('bad-frame')
      expect(err?.message).not.toContain(TOKEN.slice(2))
      expect(err?.message).not.toContain(String(PORT))
    }
  })

  it('the holder\'s refusal is its code, and the connection stays', async () => {
    const c = await connected(OFFERS, { hookHttp: true }, (id) => ({ t: 'error', re: id, code: 'io', text: 'no port' }))
    await expect(c.conn.hookListen()).rejects.toMatchObject({ code: 'io' })
    expect(c.conn.isClosed).toBe(false)
  })

  it('waits 1 s at most for an answer', async () => {
    expect(HOOK_LISTEN_WAIT_MS).toBe(1_000)
    const c = await connected(OFFERS, { hookHttp: true }, () => null)
    vi.useFakeTimers()
    const asked = c.conn.hookListen().then(() => 'answered', (e: Error & { code?: string }) => e.code)
    await vi.advanceTimersByTimeAsync(HOOK_LISTEN_WAIT_MS - 1)
    await expect(Promise.race([asked, Promise.resolve('waiting')])).resolves.toBe('waiting')
    await vi.advanceTimersByTimeAsync(1)
    await expect(asked).resolves.toBe('timeout')
    expect(c.conn.isClosed).toBe(false)
  })
})
