// The terminal channel as the connection hands it on (2.1.3-beta.43, DRAW43), on an in-memory stream with a stand-in
// holder. A frame on channel 1 is one read the holder made of its console, and one piece of output a program wrote in one
// write can come from the console in more than one read (a line, then its line feed). The app handed each on as an
// output of its own.
//  - the terminal frames one read of the link brings are one 'output', the bytes unchanged and in order;
//  - a read's output goes on as that read is taken, before the call returns: nothing is waited for, so a key's echo is
//    as early as its frame;
//  - a control message between two terminal frames stays between their outputs.
import { describe, it, expect, afterEach } from 'vitest'
import { FrameReader, encodeJsonFrame, encodeRawFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { duplexPair } from './session-helper-fake-holder'

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.1.0', started: 1, away: 120, attached: false, child: 'running', code: null,
}

const open: HolderConnection[] = []
afterEach(() => { for (const c of open.splice(0)) c.close() })

async function connected() {
  const [app, holder] = duplexPair()
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => { reader.push(chunk) })
  const hello = { proto: [1], helper: { version: '0.1.0' }, os: 'linux', arch: 'x86_64', caps: ['core', 'local'], session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000 })
  open.push(conn)
  const got: string[] = []
  conn.on('output', (bytes: Buffer) => { got.push(bytes.toString('utf8')) })
  conn.on('exit', (code: number | null) => { got.push(`exit ${code}`) })
  /** One read of the link: exactly these bytes, taken at once. */
  const read = (...frames: Buffer[]) => { app.emit('data', Buffer.concat(frames)) }
  return { conn, got, read }
}

const raw = (text: string, channel = 1) => encodeRawFrame(Buffer.from(text, 'utf8'), channel)

describe('the terminal frames one read of the link brings are one output', () => {
  it('a line and its line feed, sent apart, are handed on as one', async () => {
    const c = await connected()
    c.read(raw('\x1b[?25la line\x1b[K\r\x1b[?25h'), raw('\n'))
    expect(c.got).toEqual(['\x1b[?25la line\x1b[K\r\x1b[?25h\n'])
  })

  it('a lone frame goes on as its read is taken, and nothing of it waits for the next', async () => {
    const c = await connected()
    c.read(raw('a'))
    expect(c.got).toEqual(['a'])
    c.read(raw('b'))
    expect(c.got).toEqual(['a', 'b'])
  })

  it('the bytes are the holder\'s, unchanged and in order, a character cut between two frames included', async () => {
    const c = await connected()
    const bytes = Buffer.from('a€b', 'utf8')
    const outputs: Buffer[] = []
    c.conn.on('output', (o: Buffer) => { outputs.push(o) })
    c.read(encodeRawFrame(bytes.subarray(0, 2)), encodeRawFrame(bytes.subarray(2)))
    expect(outputs).toEqual([bytes])
  })

  it('a frame cut by the read goes on with the read that completes it, with the frames that came with its end', async () => {
    const c = await connected()
    const second = raw('second ')
    c.read(raw('first '), second.subarray(0, 6))
    expect(c.got).toEqual(['first '])
    c.read(second.subarray(6), raw('third'))
    expect(c.got).toEqual(['first ', 'second third'])
  })

  it('a control message between two terminal frames stays between them', async () => {
    const c = await connected()
    c.read(raw('the last '), raw('words'), encodeJsonFrame({ t: 'term.exit', id: 1, code: 0 }), raw('after'))
    expect(c.got).toEqual(['the last words', 'exit 0', 'after'])
  })

  // The output's own reader may close the connection, or let it go (a tab closed, an update): what came behind it in
  // the same read is then not taken as if the connection were still open.
  it('a listener that closes the connection on an output leaves the control message behind it unread', async () => {
    const c = await connected()
    c.conn.on('output', () => { c.conn.close() })
    c.read(raw('the last words'), encodeJsonFrame({ t: 'term.exit', id: 1, code: 0 }))
    expect(c.got).toEqual(['the last words'])
  })

  it('a listener that lets the connection go on an output has the rest of the read taken as a letting go', async () => {
    const c = await connected()
    let going: Promise<boolean> | undefined
    c.conn.on('output', () => { going = c.conn.letGo() })
    // The holder's answer to that letting go is in the same read; it is the connection's first request, so its id is 2.
    c.read(
      raw('the last words'),
      encodeJsonFrame({ t: 'term.exit', id: 1, code: 0 }),
      encodeJsonFrame({ t: 'term.detached', re: 2 }),
    )
    expect(c.got).toEqual(['the last words'])
    expect(await going).toBe(true)
  })

  it('a raw frame on another channel is not mixed in', async () => {
    const c = await connected()
    c.read(raw('a'), raw('x', 2), raw('b'))
    expect(c.got).toEqual(['ab'])
  })
})
