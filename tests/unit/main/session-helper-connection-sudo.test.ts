// The connection's side of the session's sudo asks (2.1.3-beta.26, planning
// #488; ADR-030 parity row Containers and sudo; docs/remote/helper-protocol.md
// section 15, capability `sudo`), on an in-memory stream with a stand-in
// holder, as session-helper-connection-paste.test.ts reads the pictures:
//  - `sudo` is acked only when the connection asks for it AND the hello
//    offers it, last, after the caps it acked before;
//  - a `sudo.ask` is reported (`sudoAsk`) only on a connection that acked
//    `sudo`, and only when it reads strictly: exactly t, ask, token, prompt;
//    `ask` a whole number from 1; the token 64 lower-case hex; the prompt at
//    most 256 bytes with no control character;
//  - answerSudo sends `sudo.answer` {id, ask, secret} (no `secret` for a
//    decline) and resolves on `sudo.passed`; refused here, with nothing sent:
//    a connection that did not ack `sudo`, an ask number that is not one, a
//    password that is empty, over 1024 bytes, or holds a NUL, CR or LF; the
//    holder's refusal rejects with its code.
import { describe, it, expect, afterEach } from 'vitest'
import {
  FrameReader, SUDO_CAP, SUDO_PROMPT_MAX, SUDO_SECRET_MAX, SUDO_TOKEN_RE,
  encodeJsonFrame, helloAck, readSudoAskFrame, sudoSecretFits, type HolderRecord, type SudoAskFrame,
} from '../../../src/main/session-helper/protocol'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.1.0', started: 1, away: 120, attached: false, child: 'running', code: null,
}
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo']
const TOKEN = 'a1'.repeat(32)
const ASK = { t: 'sudo.ask', ask: 1, token: TOKEN, prompt: '[sudo] password for dev: ' }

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

/** A connection to a stand-in holder offering `caps`; `answer` answers each
 *  `sudo.answer` the app sends (default: `sudo.passed`). */
async function connected(caps: string[], sudo: boolean, answer: (m: Json) => Json = (m) => ({ t: 'sudo.passed', re: m.id })) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t === 'sudo.answer') holder.write(encodeJsonFrame(answer(m)))
    }
  })
  const hello = { proto: [1], helper: { version: '0.1.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, sudo, pingEveryMs: 600_000 })
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  const asks: SudoAskFrame[] = []
  conn.on('sudoAsk', (a) => { asks.push(a) })
  return { conn, sent, asks, send: (m: unknown) => { holder.write(encodeJsonFrame(m)) } }
}

describe('the connection acks sudo only when it asks for it and the holder offers it', () => {
  it('asked and offered: acked last', async () => {
    const c = await connected(OFFERS, true)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', SUDO_CAP] })
    expect(c.conn.sudo).toBe(true)
    expect(SUDO_CAP).toBe('sudo')
    expect(helloAck(true, true, true, true, true, true, true).caps).toEqual(['core', 'local', 'hooks', 'mcp', 'screen', 'title', 'status', 'paste', 'sudo'])
    expect(helloAck(false, false, false, false, false, false).caps).toEqual(['core', 'local'])
  })

  it('offered, not asked (a tab with no saved sudo password): not acked, its asks not reported, and answerSudo sends nothing', async () => {
    const c = await connected(OFFERS, false)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] })
    expect(c.conn.sudo).toBe(false)
    c.send(ASK)
    await tick(30)
    expect(c.asks).toEqual([])
    await expect(c.conn.answerSudo(1, 'pw')).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(20)
    expect(c.sent).toHaveLength(1)
  })

  it('asked, not offered (a holder from before it): not acked', async () => {
    const c = await connected(OFFERS.filter((x) => x !== 'sudo'), true)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local'] })
    expect(c.conn.sudo).toBe(false)
  })
})

describe('a sudo ask is read strictly', () => {
  it('one that reads is reported as it came', async () => {
    const c = await connected(OFFERS, true)
    c.send(ASK)
    await until(() => c.asks.length === 1, 'the ask')
    expect(c.asks[0]).toEqual({ ask: 1, token: TOKEN, prompt: '[sudo] password for dev: ' })
  })

  const bad: Array<[string, Json]> = [
    ['a key more', { ...ASK, re: 1 }],
    ['no prompt', { t: 'sudo.ask', ask: 1, token: TOKEN }],
    ['ask 0', { ...ASK, ask: 0 }],
    ['ask not whole', { ...ASK, ask: 1.5 }],
    ['ask a string', { ...ASK, ask: '1' }],
    ['a token in capitals', { ...ASK, token: TOKEN.toUpperCase() }],
    ['a token one short', { ...ASK, token: TOKEN.slice(1) }],
    ['a prompt over 256 bytes', { ...ASK, prompt: 'p'.repeat(SUDO_PROMPT_MAX + 1) }],
    ['a prompt with an escape', { ...ASK, prompt: `x${String.fromCharCode(27)}[2J` }],
    ['a prompt with a line end', { ...ASK, prompt: `x${String.fromCharCode(10)}y` }],
    ['a prompt with a C1 control', { ...ASK, prompt: `x${String.fromCharCode(0x9b)}y` }],
  ]
  for (const [name, m] of bad) {
    it(`${name}: not reported`, async () => {
      const c = await connected(OFFERS, true)
      c.send(m)
      c.send({ ...ASK, ask: 9 })
      await until(() => c.asks.length === 1, 'the good ask after it')
      expect(c.asks.map((a) => a.ask)).toEqual([9])
      expect(readSudoAskFrame(m)).toBeNull()
    })
  }

  it('the limits', () => {
    expect(SUDO_PROMPT_MAX).toBe(256)
    expect(SUDO_SECRET_MAX).toBe(1024)
    expect(SUDO_TOKEN_RE.test(TOKEN)).toBe(true)
    expect(readSudoAskFrame({ ...ASK, prompt: 'p'.repeat(SUDO_PROMPT_MAX) })).not.toBeNull()
    expect(readSudoAskFrame({ ...ASK, ask: Number.MAX_SAFE_INTEGER })).not.toBeNull()
    expect(readSudoAskFrame({ ...ASK, ask: Number.MAX_SAFE_INTEGER + 1 })).toBeNull()
    expect(readSudoAskFrame(null)).toBeNull()
    expect(readSudoAskFrame([ASK])).toBeNull()
  })
})

describe('answerSudo', () => {
  it('the password: sudo.answer with it, resolved on sudo.passed', async () => {
    const c = await connected(OFFERS, true)
    await c.conn.answerSudo(3, 'correct horse')
    const a = c.sent.filter((m) => m.t === 'sudo.answer')
    expect(a).toEqual([{ t: 'sudo.answer', id: expect.any(Number), ask: 3, secret: 'correct horse' }])
  })

  it('a decline: sudo.answer with no secret', async () => {
    const c = await connected(OFFERS, true)
    await c.conn.answerSudo(4, null)
    const a = c.sent.filter((m) => m.t === 'sudo.answer')
    expect(a).toHaveLength(1)
    expect(Object.keys(a[0]).sort()).toEqual(['ask', 'id', 't'])
    expect(a[0].ask).toBe(4)
  })

  it('a password that may not be passed on, or an ask number that is not one: refused, nothing sent', async () => {
    const c = await connected(OFFERS, true)
    for (const secret of ['', 'x'.repeat(SUDO_SECRET_MAX + 1), `a${String.fromCharCode(0)}b`, `a${String.fromCharCode(13)}`, `a${String.fromCharCode(10)}b`]) {
      expect(sudoSecretFits(secret)).toBe(false)
      await expect(c.conn.answerSudo(1, secret)).rejects.toMatchObject({ code: 'bad-field' })
    }
    for (const ask of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(c.conn.answerSudo(ask, 'pw')).rejects.toMatchObject({ code: 'bad-field' })
    }
    expect(sudoSecretFits('x'.repeat(SUDO_SECRET_MAX))).toBe(true)
    expect(sudoSecretFits('pass word with spaces')).toBe(true)
    await tick(20)
    expect(c.sent.filter((m) => m.t === 'sudo.answer')).toEqual([])
  })

  it('the holder\'s refusal rejects with its code; another reply rejects', async () => {
    const c = await connected(OFFERS, true, (m) => ({ t: 'error', re: m.id, code: 'not-found', text: 'no such ask' }))
    await expect(c.conn.answerSudo(5, 'pw')).rejects.toMatchObject({ code: 'not-found' })
    const d = await connected(OFFERS, true, (m) => ({ t: 'term.resized', re: m.id }))
    await expect(d.conn.answerSudo(5, 'pw')).rejects.toMatchObject({ code: 'internal' })
  })
})
