// The connection's side of the session's canvas decisions (2.1.3-beta.31,
// planning #536; plan section 3.4, capability `inbox`), on an in-memory
// stream with a stand-in holder, as session-helper-connection-sudo.test.ts
// reads the sudo asks:
//  - `inbox` is acked only when the connection asks for it AND the hello
//    offers it, last, after the caps it acked before;
//  - inboxPut, inboxList and inboxTake send their frames only on a connection
//    that acked `inbox`, and nothing for a key or a line the holder would
//    refuse; each answer is read strictly;
//  - the holder's pump list (an `inbox.state` with no `re`) is reported only
//    on a connection that acked `inbox`, and only when it reads;
//  - a hook event's three numbers (spent, held, refused) are read only on a
//    connection that acked `inbox`; an older holder's events still read.
import { describe, it, expect, afterEach } from 'vitest'
import {
  FrameReader, INBOX_CAP, INBOX_LINE_MAX, encodeJsonFrame, type HolderRecord, type HookEventFrame, type InboxStateItem,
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
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox']
const KEY = 'c0ffee:R3'
const LINE = 'Review #3 - 2 notes · canvas_review R3'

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
 *  inbox frame the app sends (default: an empty list, or `none` per key). */
async function connected(caps: string[], inbox: boolean, answer?: (m: Json) => Json) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  const reply = answer ?? ((m: Json): Json => (m.t === 'inbox.take'
    ? { t: 'inbox.took', re: m.id, items: (m.keys as string[]).map((key) => ({ key, was: 'none' })) }
    : { t: 'inbox.state', re: m.id, items: [] }))
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (typeof m.t === 'string' && m.t.startsWith('inbox.')) holder.write(encodeJsonFrame(reply(m)))
    }
  })
  const hello = { proto: [1], helper: { version: '0.1.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, hooks: true, inbox, pingEveryMs: 600_000 })
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  const states: InboxStateItem[][] = []
  const events: HookEventFrame[] = []
  conn.on('inboxState', (items) => { states.push(items) })
  conn.on('event', (e) => { events.push(e) })
  return { conn, sent, states, events, send: (m: unknown) => { holder.write(encodeJsonFrame(m)) } }
}

describe('the connection acks inbox only when it asks for it and the holder offers it', () => {
  it('asked and offered: acked last', async () => {
    const c = await connected(OFFERS, true)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hooks', INBOX_CAP] })
    expect(c.conn.inbox).toBe(true)
  })

  it('offered, not asked: not acked, and no inbox frame is sent', async () => {
    const c = await connected(OFFERS, false)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hooks'] })
    expect(c.conn.inbox).toBe(false)
    await expect(c.conn.inboxPut(KEY, LINE)).rejects.toMatchObject({ code: 'unknown-type' })
    await expect(c.conn.inboxList()).rejects.toMatchObject({ code: 'unknown-type' })
    await expect(c.conn.inboxTake([KEY])).rejects.toMatchObject({ code: 'unknown-type' })
    await tick(20)
    expect(c.sent).toHaveLength(1)
  })

  it('asked, not offered (an older holder): not acked', async () => {
    const c = await connected(OFFERS.filter((x) => x !== INBOX_CAP), true)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'hooks'] })
    expect(c.conn.inbox).toBe(false)
  })
})

describe('the inbox frames', () => {
  it('a put sends its key and line, and resolves the holder\'s whole list', async () => {
    const c = await connected(OFFERS, true, (m) => ({ t: 'inbox.state', re: m.id, items: [{ key: KEY, state: 'held', offers: 0 }] }))
    await expect(c.conn.inboxPut(KEY, LINE)).resolves.toEqual([{ key: KEY, state: 'held', offers: 0 }])
    expect(c.sent[1]).toMatchObject({ t: 'inbox.put', key: KEY, line: LINE })
  })

  it('a key or a line the holder would refuse sends nothing', async () => {
    const c = await connected(OFFERS, true)
    for (const [key, line] of [['a b', LINE], ['', LINE], [KEY, ''], [KEY, 'x'.repeat(INBOX_LINE_MAX + 1)], [KEY, `a${String.fromCharCode(10)}b`], [KEY, `a${String.fromCharCode(0x9b)}b`]]) {
      await expect(c.conn.inboxPut(key, line), JSON.stringify([key, line])).rejects.toMatchObject({ code: 'bad-field' })
    }
    await expect(c.conn.inboxTake(['a b'])).rejects.toMatchObject({ code: 'bad-field' })
    await expect(c.conn.inboxTake(Array.from({ length: 33 }, (_, i) => `k${i}`))).rejects.toMatchObject({ code: 'bad-field' })
    await expect(c.conn.inboxTake([])).resolves.toEqual([])
    await tick(20)
    expect(c.sent).toHaveLength(1)
  })

  it('a list asks for the list and reads it strictly', async () => {
    const c = await connected(OFFERS, true, (m) => ({ t: 'inbox.state', re: m.id, items: [{ key: KEY, state: 'offered', offers: 2 }, { key: 'c0ffee:v2:approved', state: 'handed', offers: 1 }] }))
    await expect(c.conn.inboxList()).resolves.toEqual([{ key: KEY, state: 'offered', offers: 2 }, { key: 'c0ffee:v2:approved', state: 'handed', offers: 1 }])
    expect(c.sent[1]).toMatchObject({ t: 'inbox.list' })
  })

  it('an answer that does not read rejects', async () => {
    for (const bad of [
      { items: [{ key: KEY, state: 'lost', offers: 0 }] },
      { items: [{ key: KEY, state: 'held', offers: 4 }] },
      { items: [{ key: KEY, state: 'held', offers: 0 }, { key: KEY, state: 'held', offers: 0 }] },
      { items: [{ key: KEY, state: 'held', offers: 0, line: LINE }] },
      { items: Array.from({ length: 33 }, (_, i) => ({ key: `k${i}`, state: 'held', offers: 0 })) },
      { items: 'none' },
    ]) {
      const c = await connected(OFFERS, true, (m) => ({ t: 'inbox.state', re: m.id, ...bad }))
      await expect(c.conn.inboxList(), JSON.stringify(bad)).rejects.toMatchObject({ code: 'bad-frame' })
    }
  })

  it('a take reads one entry for each key asked, and no other', async () => {
    const ok = await connected(OFFERS, true, (m) => ({ t: 'inbox.took', re: m.id, items: [{ key: KEY, was: 'offered' }, { key: 'c0ffee:R4', was: 'held' }] }))
    await expect(ok.conn.inboxTake([KEY, 'c0ffee:R4'])).resolves.toEqual([{ key: KEY, was: 'offered' }, { key: 'c0ffee:R4', was: 'held' }])
    expect(ok.sent[1]).toMatchObject({ t: 'inbox.take', keys: [KEY, 'c0ffee:R4'] })
    for (const items of [
      [{ key: KEY, was: 'held' }],
      [{ key: KEY, was: 'held' }, { key: 'c0ffee:R9', was: 'held' }],
      [{ key: KEY, was: 'held' }, { key: KEY, was: 'held' }],
      [{ key: KEY, was: 'gone' }, { key: 'c0ffee:R4', was: 'held' }],
    ]) {
      const c = await connected(OFFERS, true, (m) => ({ t: 'inbox.took', re: m.id, items }))
      await expect(c.conn.inboxTake([KEY, 'c0ffee:R4']), JSON.stringify(items)).rejects.toMatchObject({ code: 'bad-frame' })
    }
  })

  it('the holder\'s refusal rejects with its code', async () => {
    const c = await connected(OFFERS, true, (m) => ({ t: 'error', re: m.id, code: 'bad-field', text: 'the launch did not ask for the inbox' }))
    await expect(c.conn.inboxPut(KEY, LINE)).rejects.toMatchObject({ code: 'bad-field' })
  })
})

describe("the holder's pump list", () => {
  it('reported on a connection that acked inbox, when it reads', async () => {
    const c = await connected(OFFERS, true)
    c.send({ t: 'inbox.state', items: [{ key: KEY, state: 'handed', offers: 1 }] })
    await until(() => c.states.length === 1, 'the pump list')
    expect(c.states[0]).toEqual([{ key: KEY, state: 'handed', offers: 1 }])
    c.send({ t: 'inbox.state', items: [{ key: KEY, state: 'nope', offers: 1 }] })
    c.send({ t: 'inbox.state', items: [{ key: KEY, state: 'held', offers: 0 }], extra: 1 })
    await tick(30)
    expect(c.states).toHaveLength(1)
  })

  it('never reported on a connection that did not ack inbox', async () => {
    const c = await connected(OFFERS, false)
    c.send({ t: 'inbox.state', items: [{ key: KEY, state: 'handed', offers: 1 }] })
    await tick(30)
    expect(c.states).toEqual([])
  })
})

describe("a hook event's three numbers", () => {
  const ev = (extra: Json = {}): Json => ({ t: 'event', seq: 7, kind: 'Stop', payload: { hook_event_name: 'Stop' }, ...extra })

  it('read on a connection that acked inbox, and an event with none still reads', async () => {
    const c = await connected(OFFERS, true)
    c.send(ev({ spent: 12, held: 3, refused: 1, lost: 2 }))
    c.send(ev({ seq: 8 }))
    await until(() => c.events.length === 2, 'two events')
    expect(c.events[0]).toEqual({ seq: 7, kind: 'Stop', payload: { hook_event_name: 'Stop' }, lost: 2, spent: 12, held: 3, refused: 1 })
    expect(c.events[1]).toEqual({ seq: 8, kind: 'Stop', payload: { hook_event_name: 'Stop' } })
  })

  it('an event carrying them on a connection that did not ack inbox does not read', async () => {
    const c = await connected(OFFERS, false)
    c.send(ev({ spent: 12 }))
    c.send(ev({ seq: 8 }))
    await until(() => c.events.length === 1, 'one event')
    expect(c.events[0].seq).toBe(8)
  })

  it('a number that is not a whole one does not read', async () => {
    const c = await connected(OFFERS, true)
    for (const extra of [{ spent: -1 }, { held: 1.5 }, { refused: '2' }]) c.send(ev(extra))
    c.send(ev({ seq: 9 }))
    await until(() => c.events.length === 1, 'one event')
    expect(c.events[0].seq).toBe(9)
  })
})
