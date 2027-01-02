// The app's side of a held session's own conversation files (capability
// `conversation`, helper 0.7.0; docs/remote/helper-protocol.md section 15,
// "The conversation files"), on an in-memory stream with a stand-in holder:
//  - `conversation` is acked only where the holder offers it, last, and an
//    older holder is asked nothing;
//  - a list is read strictly: numbers, kinds, sizes, times and a
//    conversation's own id, and nothing else (a path among them refuses it);
//  - a read sends a number and a generation and takes the bytes of channel 3
//    until the holder's closing message; more bytes than asked, a wrong
//    generation or length, and bytes with no read open are refused.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { FrameReader, encodeJsonFrame, encodeRawFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>
interface Ask { gen: number; n: number; from: number; max: number }
/** The two calls, and whether the connection may make them. */
type Conn = HolderConnection & {
  readonly conversation: boolean
  listConversation(): Promise<{ gen: number; cut: boolean; entries: Array<{ n: number; kind: string; size: number; time: number; id: string | null }> }>
  readConversation(ask: Ask): Promise<{ bytes: Buffer; size: number }>
}

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.7.0', started: 1765190000000, away: 120, attached: false, child: 'waiting', code: null,
}
const BEFORE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'sudo', 'inbox', 'health', 'usage', 'limits', 'hook-http', 'reading']
const OFFERS = [...BEFORE, 'conversation']
const ID = '0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00'
const ENTRY = { n: 1, kind: 'conversation', size: 10, time: 1765190000000, id: ID }
const MIB = 1024 * 1024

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

/** What the stand-in holder writes back to one request. */
type Answer = (m: Json, send: { json(v: Json): void; bytes(b: Buffer): void; terminal(b: Buffer): void; together(...frames: Buffer[]): void }) => void

async function connected(caps: string[], answer: Answer = () => {}) {
  const [app, holder] = duplexPair()
  const sent: Json[] = []
  const reader = new FrameReader('app_to_helper')
  const send = {
    json: (v: Json) => { holder.write(encodeJsonFrame(v)) },
    bytes: (b: Buffer) => { holder.write(encodeRawFrame(b, 3)) },
    terminal: (b: Buffer) => { holder.write(encodeRawFrame(b, 1)) },
    // Frames that come in one read of the link.
    together: (...frames: Buffer[]) => { holder.write(Buffer.concat(frames)) },
  }
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      if (f.kind !== 0) continue
      const m = f.json as Json
      sent.push(m)
      if (m.t !== 'hello.ack' && m.t !== 'ping') answer(m, send)
    }
  })
  const hello = { proto: [1], helper: { version: '0.7.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'new' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = (await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000 })) as Conn
  open.push(conn)
  await until(() => sent.length >= 1, 'the hello.ack')
  return { conn, sent, send }
}

/** The bytes of a read in frames of 64 KiB, then its closing message. */
const reads = (content: Buffer, over: Json = {}): Answer => (m, send) => {
  const from = m.from as number
  const part = content.subarray(from, from + (m.max as number))
  for (let at = 0; at < part.length; at += 65_536) send.bytes(part.subarray(at, at + 65_536))
  send.json({ t: 'conversation.chunk', re: m.id, gen: m.gen, n: m.n, from, len: part.length, size: content.length, ...over })
}

const listing = (over: Json = {}): Answer => (m, send) => {
  send.json({ t: 'conversation.listing', re: m.id, gen: 3, cut: false, entries: [ENTRY, { n: 2, kind: 'agent', size: 0, time: 5 }], ...over })
}

const ASK: Ask = { gen: 3, n: 1, from: 0, max: MIB }
const code = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { code?: string }) => e.code ?? e.message)

describe('the connection acks conversation only where the holder offers it', () => {
  it('offered: acked last', async () => {
    const c = await connected(OFFERS)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', 'usage', 'limits', 'reading', 'conversation'] })
    expect(c.conn.conversation).toBe(true)
  })

  it('a helper before 0.7.0: the ack is as before, and nothing is asked', async () => {
    const c = await connected(BEFORE)
    expect(c.sent[0]).toEqual({ t: 'hello.ack', proto: 1, caps: ['core', 'local', 'health', 'usage', 'limits', 'reading'] })
    expect(c.conn.conversation).toBe(false)
    expect(await code(c.conn.listConversation())).toBe('unknown-type')
    expect(await code(c.conn.readConversation(ASK))).toBe('unknown-type')
    await tick(30)
    expect(c.sent).toHaveLength(1)
    expect(c.conn.isClosed).toBe(false)
  })
})

describe('listConversation', () => {
  it('sends its id alone and reads the entries, an entry with no id as null', async () => {
    const c = await connected(OFFERS, listing())
    await expect(c.conn.listConversation()).resolves.toEqual({
      gen: 3, cut: false, entries: [{ n: 1, kind: 'conversation', size: 10, time: 1765190000000, id: ID }, { n: 2, kind: 'agent', size: 0, time: 5, id: null }],
    })
    expect(Object.keys(c.sent[1]).sort()).toEqual(['id', 't'])
    expect(c.sent[1].t).toBe('conversation.list')
  })

  it('refuses a list that names a path, or does not read, and says nothing of it', async () => {
    const path = '/home/u/.folder/a.jsonl'
    const bad: Json[] = [
      { entries: [{ ...ENTRY, path }] },
      { entries: [{ ...ENTRY, id: path }] },
      { entries: [{ ...ENTRY, name: 'a.jsonl' }] },
      { entries: [{ ...ENTRY, kind: path }] },
      { entries: [ENTRY, ENTRY] },
      { entries: [{ ...ENTRY, n: 0 }] },
      { entries: [{ ...ENTRY, size: -1 }] },
      { entries: Array.from({ length: 513 }, (_v, i) => ({ n: i + 1, kind: 'beside', size: 1, time: 1 })) },
      { path },
      { gen: 0 },
      { cut: 'no' },
      { entries: null },
    ]
    for (const over of bad) {
      const c = await connected(OFFERS, listing(over))
      const err = await c.conn.listConversation().then(() => null, (e: Error & { code?: string }) => e)
      expect(err?.code, JSON.stringify(over).slice(0, 80)).toBe('bad-frame')
      expect(err?.message).not.toContain('.folder')
      c.conn.close()
    }
  })

  it('the holder\'s refusal is its code, and the connection stays', async () => {
    const c = await connected(OFFERS, (m, send) => send.json({ t: 'error', re: m.id, code: 'busy', text: 'one at a time' }))
    expect(await code(c.conn.listConversation())).toBe('busy')
    expect(c.conn.isClosed).toBe(false)
  })
})

describe('readConversation', () => {
  it('sends a number and a generation alone, and gathers the bytes of channel 3', async () => {
    const content = Buffer.alloc(200_000, 0).map((_v, i) => i % 251)
    const c = await connected(OFFERS, reads(Buffer.from(content)))
    const got = await c.conn.readConversation({ gen: 3, n: 1, from: 10, max: MIB })
    expect(got.size).toBe(200_000)
    expect(got.bytes.equals(Buffer.from(content).subarray(10))).toBe(true)
    expect(c.sent[1]).toEqual({ t: 'conversation.read', id: c.sent[1].id, gen: 3, n: 1, from: 10, max: MIB })
  })

  it('takes terminal output between the bytes, and keeps it out of them', async () => {
    const c = await connected(OFFERS, (m, send) => {
      send.bytes(Buffer.from('abc'))
      send.terminal(Buffer.from('screen'))
      send.bytes(Buffer.from('def'))
      send.json({ t: 'conversation.chunk', re: m.id, gen: 3, n: 1, from: 0, len: 6, size: 6 })
    })
    const output: string[] = []
    c.conn.on('output', (b: Buffer) => output.push(b.toString()))
    await expect(c.conn.readConversation(ASK)).resolves.toEqual({ bytes: Buffer.from('abcdef'), size: 6 })
    expect(output).toEqual(['screen'])
  })

  it('a piece is copied as it arrives, into the read\'s own buffer: the pieces themselves are not kept', async () => {
    const taken: Buffer[] = []
    const push = FrameReader.prototype.push
    const spy = vi.spyOn(FrameReader.prototype, 'push').mockImplementation(function (this: FrameReader, chunk: Buffer) {
      const frames = push.call(this, chunk)
      for (const f of frames) if (f.kind === 1 && f.channel === 3) taken.push(f.bytes)
      return frames
    })
    try {
      const c = await connected(OFFERS, (_m, send) => {
        send.bytes(Buffer.from('ab'))
        send.bytes(Buffer.from('c'))
      })
      const read = c.conn.readConversation(ASK)
      await until(() => taken.length === 2, 'the two pieces')
      // Written over once the connection has taken them: what the read answers is its own copy.
      for (const piece of taken) piece.fill('*')
      c.send.json({ t: 'conversation.chunk', re: c.sent[1].id, gen: 3, n: 1, from: 0, len: 3, size: 3 })
      await expect(read).resolves.toEqual({ bytes: Buffer.from('abc'), size: 3 })
    } finally {
      spy.mockRestore()
    }
  })

  it('hands the terminal frames of one read on as one output, pieces between them, and keeps those before a refused one', async () => {
    const c = await connected(OFFERS)
    const output: string[] = []
    c.conn.on('output', (b: Buffer) => output.push(b.toString()))
    const read = code(c.conn.readConversation({ ...ASK, max: 4 }))
    await until(() => c.sent.length === 2, 'the read')
    const screen = (text: string) => encodeRawFrame(Buffer.from(text), 1)
    const piece = (text: string) => encodeRawFrame(Buffer.from(text), 3)
    c.send.together(screen('a'), piece('12'), screen('b'))
    await until(() => output.length > 0, 'the output')
    expect(output).toEqual(['ab'])
    // One byte past what was asked: the connection ends, after what came before that piece.
    c.send.together(screen('c'), piece('345'), screen('d'))
    await until(() => c.conn.isClosed, 'the close')
    expect(output).toEqual(['ab', 'c'])
    expect(await read).toBe('io')
  })

  it('a second read while one is open is refused, and sends nothing', async () => {
    const c = await connected(OFFERS)
    const first = code(c.conn.readConversation(ASK))
    expect(await code(c.conn.readConversation(ASK))).toBe('busy')
    await tick(20)
    expect(c.sent).toHaveLength(2)
    c.send.bytes(Buffer.from('x'))
    c.send.json({ t: 'conversation.chunk', re: c.sent[1].id, gen: 3, n: 1, from: 0, len: 1, size: 1 })
    expect(await first).toBe('resolved')
  })

  it('more bytes than asked for closes the connection', async () => {
    const c = await connected(OFFERS, (m, send) => {
      send.bytes(Buffer.from('12345'))
      send.json({ t: 'conversation.chunk', re: m.id, gen: 3, n: 1, from: 0, len: 5, size: 5 })
    })
    expect(await code(c.conn.readConversation({ ...ASK, max: 4 }))).toBe('io')
    expect(c.conn.isClosed).toBe(true)
  })

  it('an empty piece closes the connection: the holder never sends one', async () => {
    const c = await connected(OFFERS, (m, send) => {
      send.bytes(Buffer.alloc(0))
      send.json({ t: 'conversation.chunk', re: m.id, gen: 3, n: 1, from: 0, len: 0, size: 0 })
    })
    expect(await code(c.conn.readConversation(ASK))).toBe('io')
    expect(c.conn.isClosed).toBe(true)
  })

  it('bytes after the end close the connection', async () => {
    const c = await connected(OFFERS, reads(Buffer.from('abc')))
    await c.conn.readConversation(ASK)
    c.send.bytes(Buffer.from('more'))
    await until(() => c.conn.isClosed, 'the close')
  })

  it('a closing message that does not match what was asked or what came is refused', async () => {
    for (const over of [{ gen: 4 }, { n: 2 }, { from: 1 }, { len: 2 }, { len: 4 }, { size: -1 }, { path: '/a/b.jsonl' }, { t: 'conversation.listing' }]) {
      const c = await connected(OFFERS, reads(Buffer.from('abc'), over as Json))
      expect(await code(c.conn.readConversation(ASK)), JSON.stringify(over)).toBe('bad-frame')
      c.conn.close()
    }
  })

  it('an ask out of bounds is not sent', async () => {
    const c = await connected(OFFERS, reads(Buffer.from('abc')))
    for (const bad of [{ gen: 0 }, { n: 0 }, { from: -1 }, { from: 0.5 }, { max: 0 }, { max: MIB + 1 }, { gen: 2 ** 53 }]) {
      expect(await code(c.conn.readConversation({ ...ASK, ...bad })), JSON.stringify(bad)).toBe('bad-field')
    }
    await tick(30)
    expect(c.sent).toHaveLength(1)
  })

  it('the holder\'s refusal is its code, and the next read may go', async () => {
    let refuse = true
    const c = await connected(OFFERS, (m, send) => {
      if (refuse) send.json({ t: 'error', re: m.id, code: 'not-found', text: 'no such entry' })
      else reads(Buffer.from('abc'))(m, send)
      refuse = false
    })
    expect(await code(c.conn.readConversation(ASK))).toBe('not-found')
    await expect(c.conn.readConversation(ASK)).resolves.toEqual({ bytes: Buffer.from('abc'), size: 3 })
  })

  it('an answer later than the app waits keeps the connection, and the next read goes after it', async () => {
    const c = await connected(OFFERS)
    vi.useFakeTimers()
    const late = code(c.conn.readConversation(ASK))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await late).toBe('timeout')
    vi.useRealTimers()
    expect(await code(c.conn.readConversation(ASK))).toBe('busy')
    const notices: string[] = []
    c.conn.on('notice', (n: string) => notices.push(n))
    c.send.bytes(Buffer.from('abc'))
    c.send.json({ t: 'conversation.chunk', re: c.sent[1].id, gen: 3, n: 1, from: 0, len: 3, size: 3 })
    await tick(20)
    expect(c.conn.isClosed).toBe(false)
    const next = c.conn.readConversation(ASK)
    await until(() => c.sent.length === 3, 'the next ask')
    c.send.json({ t: 'conversation.chunk', re: c.sent[2].id, gen: 3, n: 1, from: 0, len: 0, size: 3 })
    await expect(next).resolves.toEqual({ bytes: Buffer.alloc(0), size: 3 })
    expect(notices).toEqual([])
  })

  it('a connection that closes during a read rejects it', async () => {
    const c = await connected(OFFERS, (_m, send) => send.bytes(Buffer.from('ab')))
    const asked = code(c.conn.readConversation(ASK))
    await until(() => c.sent.length === 2, 'the ask')
    c.conn.close()
    expect(await asked).toBe('io')
  })
})
