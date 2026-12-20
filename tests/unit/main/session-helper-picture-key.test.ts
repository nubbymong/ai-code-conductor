// The connection's side of the picture's key and its turn (lane MACP41, stage 2 of the first lane
// of 2.1.3-beta.41, issue 813; docs/remote/helper-protocol.md section 15, "The session's picture";
// the design's section 2.3, "The key belongs to the connection that answered file.stored").
//
// A key that pastes a picture is not typed: `putPicture` answers `file.stored` with a ONE-USE press
// tied to the connection that got the answer, and the door sends the key through it, never through
// the tab's write (which queues while the link is off, and whose queue a reconnect carries to the
// next connection). On a shared clipboard a key that arrives late pastes somebody else's picture.
// So, on a stand-in holder over an in-memory stream:
//  - the key is one raw frame on the terminal channel, written once, and the press says so when it
//    is written (the placeholder wait starts then, not when the key was handed over);
//  - a key waiting behind a ping, or sent back as not taken, is dropped when the link closes: no
//    takeUnsent, no next connection, no resend;
//  - a key still behind a ping when the door gives its answer (settle) is never sent, and settle
//    says it never left, so file.done goes; a key that left says so, and file.done does not;
//  - a key not written by the deadline (15 s after file.stored) is never written;
//  - file.done is one frame {t, put}, only to a holder that offers `picture`, only while open, once;
//  - the closed answer `no-reader` carries its closed word `why`, no other answer does, and no text
//    of the holder is kept.
// Clocks are passed in; nothing here waits for a real deadline.
import { describe, it, expect, afterEach } from 'vitest'
import { createHash } from 'crypto'
import {
  FrameReader, PASTE_CHANNEL, TERMINAL_CHANNEL, PICTURE_CAP, PICTURE_KEY_WINDOW_MS, encodeJsonFrame, type HolderRecord,
} from '../../../src/main/session-helper/protocol'
import { HolderConnection, INPUT_FRAMES_PER_PING } from '../../../src/main/session-helper/connection'
import type { PictureKey } from '../../../src/main/session-helper/picture-press'
import { duplexPair } from './session-helper-fake-holder'

type Json = Record<string, unknown>

const SID = 'rm0123456789abcdef0123456789abc'
const NONCE = '0123456789abcdef0123456789abcdef'
const RECORD: HolderRecord = {
  v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: NONCE,
  helper: '0.5.0', started: 1, away: 120, attached: false, child: 'running', code: null,
}
const OLD = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
const NEW = [...OLD, 'app', PICTURE_CAP]
const KEY = '\u001bv'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = performance.now() + ms
  while (!cond()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

/** A clock that is passed in: `after` runs its function when `advance` has moved past it. */
function manualClock() {
  const timers: Array<{ at: number; run: () => void; live: boolean }> = []
  let now = 0
  return {
    after(ms: number, run: () => void): () => void {
      const t = { at: now + ms, run, live: true }
      timers.push(t)
      return () => { t.live = false }
    },
    advance(ms: number): void {
      now += ms
      for (const t of timers) if (t.live && t.at <= now) { t.live = false; t.run() }
    },
    pending: () => timers.filter((t) => t.live).length,
  }
}

const open: HolderConnection[] = []
afterEach(() => { for (const c of open.splice(0)) c.close() })

type FromApp = { kind: 0; channel: number; json: Json } | { kind: 1; channel: number; bytes: Buffer }

/** The stand-in answers each ping with its pong unless `pongs.manual` keeps them back until `answer()`. */
async function connected(caps: string[]) {
  const [app, holder] = duplexPair()
  const frames: FromApp[] = []
  const pongs: { queued: unknown[]; manual: boolean } = { queued: [], manual: false }
  const reader = new FrameReader('app_to_helper')
  holder.on('data', (chunk: Buffer) => {
    for (const f of reader.push(chunk)) {
      frames.push(f.kind === 0 ? { kind: 0, channel: f.channel, json: f.json as Json } : { kind: 1, channel: f.channel, bytes: f.bytes })
      if (f.kind !== 0) continue
      const m = f.json as Json
      if (m.t === 'ping') {
        if (pongs.manual) pongs.queued.push(m.id)
        else holder.write(encodeJsonFrame({ t: 'pong', re: m.id }))
      }
    }
  })
  const hello = { proto: [1], helper: { version: '0.5.0' }, os: 'macos', arch: 'aarch64', caps, session: { sid: SID, state: 'live' } }
  holder.write(`AICC-HELLO ${NONCE} ${JSON.stringify(hello)}\n`)
  const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, paste: true, pingEveryMs: 600_000 })
  open.push(conn)
  await until(() => frames.length >= 1, 'the hello.ack')
  const json = () => frames.filter((f): f is Extract<FromApp, { kind: 0 }> => f.kind === 0).map((f) => f.json)
  const raw = (channel: number) => frames.filter((f): f is Extract<FromApp, { kind: 1 }> => f.kind === 1 && f.channel === channel).map((f) => f.bytes)
  const keys = () => raw(TERMINAL_CHANNEL).filter((b) => b.equals(Buffer.from(KEY)))
  const send = (m: unknown) => { holder.write(encodeJsonFrame(m)) }
  const answer = () => { holder.write(encodeJsonFrame({ t: 'pong', re: pongs.queued.shift() })) }
  /** The holder's `busy` for typed input it did not take, then the pong that counts it. */
  const refuseTyped = () => { holder.write(encodeJsonFrame({ t: 'error', code: 'busy', text: 'the program is not reading its input' })) }
  return { conn, frames, json, raw, keys, send, pongs, answer, refuseTyped, holder }
}
type Connected = Awaited<ReturnType<typeof connected>>

/** One picture stored: its press, and the file.put id the holder was asked. */
async function stored(c: Connected, o: { current?: () => boolean; clock?: ReturnType<typeof manualClock> } = {}) {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const n = c.json().filter((m) => m.t === 'file.put').length
  const put = c.conn.putPicture(`paste-${n + 1}.png`, bytes, { current: o.current ?? (() => true), ...(o.clock ? { clock: o.clock } : {}) })
  await until(() => c.raw(PASTE_CHANNEL).length === n + 1, 'the picture\'s bytes')
  const header = c.json().filter((m) => m.t === 'file.put')[n]
  c.send({ t: 'file.stored', re: header.id, sha256: sha(bytes) })
  return put
}

/** The connection's resend wait (the pong that sent a frame back has been read): a private of the connection, read here and nowhere else. */
const resending = (c: Connected): boolean => (c.conn as unknown as { resendTimer?: unknown }).resendTimer !== undefined

/** How many keys the connection still holds on to (a private of the connection, read here and nowhere else). */
const keysHeld = (c: Connected): number => (c.conn as unknown as { pressKeys: Map<unknown, unknown> }).pressKeys.size

/** A window of typed input sends a ping; with `pongs.manual` it stays out until answered. */
function typeAWindow(c: Connected): void {
  for (let i = 0; i < INPUT_FRAMES_PER_PING; i++) c.conn.sendInput(Buffer.from('a'))
}

describe('putPicture: the answer carries the picture\'s turn and its one-use key', () => {
  it('resolves with the hash, the number of the put the holder was asked (even), and a press', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Number.isInteger(s.put) && s.put % 2 === 0).toBe(true)
    expect(s.put).toBe(c.json().find((m) => m.t === 'file.put')!.id)
    expect(Object.keys(s).sort()).toEqual(['press', 'put', 'sha256'])
    for (const m of ['press', 'settle', 'done'] as const) expect(typeof (s.press as PictureKey)[m]).toBe('function')
  })

  it('putFile keeps its own answer: the hash alone', async () => {
    const c = await connected(NEW)
    const bytes = Buffer.from('x')
    const put = c.conn.putFile('paste-1.png', bytes)
    await until(() => c.raw(PASTE_CHANNEL).length === 1, 'the bytes')
    c.send({ t: 'file.stored', re: c.json().find((m) => m.t === 'file.put')!.id, sha256: sha(bytes) })
    await expect(put).resolves.toEqual({ sha256: sha(bytes) })
  })
})

describe('the key goes through its press: one raw frame, written once, said when it is written', () => {
  it('written at once when nothing waits: the press resolves sent, with the key on the terminal channel', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    expect(c.keys()).toHaveLength(1)
    // Used: a second press of the same press is not a second key.
    await expect(s.press.press(KEY)).resolves.toBe('expired')
    await tick(30)
    expect(c.keys()).toHaveLength(1)
  })

  it('behind a ping it waits for the pong: the press says sent only once the key is written', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    c.pongs.manual = true
    typeAWindow(c)
    await until(() => c.pongs.queued.length === 1, 'a ping to answer')
    let said: string | undefined
    void s.press.press(KEY).then((v) => { said = v })
    await tick(30)
    expect(said).toBeUndefined()
    expect(c.keys()).toHaveLength(0)
    c.answer()
    await until(() => said !== undefined, 'the press')
    expect(said).toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
  })

  it('the tab is no longer the one the press was made for: nothing is written, and it says the link changed', async () => {
    const c = await connected(NEW)
    let current = true
    const s = await stored(c, { current: () => current })
    current = false
    await expect(s.press.press(KEY)).resolves.toBe('link-changed')
    await tick(30)
    expect(c.keys()).toEqual([])
  })

  it('a closed connection: nothing is written, and it says the link changed', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    c.conn.close()
    await expect(s.press.press(KEY)).resolves.toBe('link-changed')
    expect(c.keys()).toEqual([])
  })
})

describe('a key never outlives its connection', () => {
  it('waiting behind a ping when the link closes: dropped, said, never carried to the next connection', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    c.pongs.manual = true
    typeAWindow(c)
    await until(() => c.pongs.queued.length === 1, 'a ping to answer')
    const said = s.press.press(KEY)
    await tick(20)
    c.conn.close()
    await expect(said).resolves.toBe('link-changed')
    // What a reconnect carries (HelperPty reconnect): typed and never sent. The key is not in it.
    const carried = c.conn.takeUnsent()
    expect(carried.every((b) => !b.equals(Buffer.from(KEY)))).toBe(true)
    expect(c.keys()).toEqual([])
    expect(s.press.settle()).toBe(false)
  })

  it('sent back as not taken, then the link closes: dropped, not carried, not written again', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    // The program read none of it: `busy` for it, the ping that follows, and the pong that counts it put the frame back for a resend.
    c.pongs.manual = true
    c.refuseTyped()
    await until(() => c.pongs.queued.length === 1, 'the ping after the refusal')
    c.answer()
    await until(() => resending(c), 'the resend wait')
    c.conn.close()
    const carried = c.conn.takeUnsent()
    expect(carried.every((b) => !b.equals(Buffer.from(KEY)))).toBe(true)
    await tick(60)
    expect(c.keys()).toHaveLength(1)
  })

  it('a link that drops just after the key: the key went once, and a close sends no file.done', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    c.conn.close()
    // It left: the holder may have read it, so the turn is not ended from here.
    expect(s.press.settle()).toBe(true)
    s.press.done()
    await tick(30)
    expect(c.keys()).toHaveLength(1)
    expect(c.json().filter((m) => m.t === 'file.done')).toEqual([])
  })
})

describe('the door gave its answer: a key that has not left is withdrawn', () => {
  it('a key still behind a ping when the door gives up is never sent; settle says it never left', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    c.pongs.manual = true
    typeAWindow(c)
    await until(() => c.pongs.queued.length === 1, 'a ping to answer')
    void s.press.press(KEY)
    await tick(20)
    // The door answers (it gave up) while the key waits for the pong.
    expect(s.press.settle()).toBe(false)
    c.answer()
    await tick(60)
    expect(c.keys()).toEqual([])
    expect(c.conn.takeUnsent().every((b) => !b.equals(Buffer.from(KEY)))).toBe(true)
  })

  it('a key that was sent back as not taken and waits for its resend is withdrawn too', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    c.pongs.manual = true
    c.refuseTyped()
    await until(() => c.pongs.queued.length === 1, 'the ping after the refusal')
    c.answer()
    await until(() => resending(c), 'the resend wait')
    // Back in the queue, waiting for its resend: it did not reach the program, so the door's answer withdraws it.
    expect(s.press.settle()).toBe(false)
    await until(() => !resending(c), 'the resend')
    await tick(30)
    expect(c.keys()).toHaveLength(1)
  })

  it('past the deadline a key waiting for its resend is dropped, not sent again', async () => {
    const clock = manualClock()
    const c = await connected(NEW)
    const s = await stored(c, { clock })
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    c.pongs.manual = true
    c.refuseTyped()
    await until(() => c.pongs.queued.length === 1, 'the ping after the refusal')
    c.answer()
    await until(() => resending(c), 'the resend wait')
    clock.advance(PICTURE_KEY_WINDOW_MS)
    await until(() => !resending(c), 'the resend wait to end')
    await tick(30)
    expect(c.keys()).toHaveLength(1)
  })

  it('a key that left and was taken: settle says it left', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    expect(s.press.settle()).toBe(true)
  })
})

// Review of stage 2, finding 4(b): a key the holder took stayed in the connection's table until the connection
// closed, one small entry for every paste in a long session. The pong that counts it as taken lets it go; one the
// holder sent back is kept for its resend, and let go once a pong counts it taken then.
describe('a key the holder took is forgotten, not kept to the close', () => {
  it('written, then counted as taken by the next pong: no longer held', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    expect(keysHeld(c)).toBe(1)
    // A window of typed input sends the ping whose pong counts the key as taken.
    typeAWindow(c)
    await until(() => keysHeld(c) === 0, 'the pong that counts the key')
    expect(c.keys()).toHaveLength(1)
  })

  it('sent back as not taken, kept for its resend, and forgotten once it is taken then', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    c.pongs.manual = true
    c.refuseTyped()
    await until(() => c.pongs.queued.length === 1, 'the ping after the refusal')
    c.pongs.manual = false
    c.answer()
    await until(() => resending(c), 'the resend wait')
    expect(keysHeld(c)).toBe(1)
    await until(() => c.keys().length === 2, 'the key sent again')
    typeAWindow(c)
    await until(() => keysHeld(c) === 0, 'the pong that counts the key taken')
    expect(c.keys()).toHaveLength(2)
  })

  // Left from the review of stage 2: the boundary of the pong's count. A pong counts the frames before
  // the last `refused` ones as taken (slice(0, length - refused)), and the last `refused` as sent back.
  // Five typed frames, then the key, then one `busy`: the one refused frame is the KEY, the five typed
  // ones were taken. Cut at the wrong end (slice(refused)), the key is forgotten as taken and a close
  // then carries it to the next connection, where it would paste somebody else's picture.
  it('five typed frames, then the key, one busy and the pong: the five are counted taken, the key (the one sent back) is still held; a close then carries nothing', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    for (let i = 0; i < 5; i++) c.conn.sendInput(Buffer.from('a'))
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    expect(keysHeld(c)).toBe(1)
    c.pongs.manual = true
    c.refuseTyped()
    await until(() => c.pongs.queued.length === 1, 'the ping after the refusal')
    c.answer()
    await until(() => resending(c), 'the resend wait')
    // The key was the refused frame: held for its resend, not forgotten with the five that were taken.
    expect(keysHeld(c)).toBe(1)
    c.conn.close()
    expect(c.conn.takeUnsent()).toEqual([])
    expect(keysHeld(c)).toBe(0)
  })
})

describe('the deadline: 15 s after file.stored, a key that has not been written is never written', () => {
  it('the window is 15 s', () => {
    expect(PICTURE_KEY_WINDOW_MS).toBe(15_000)
  })

  it('past the deadline a key still behind a ping is dropped: expired, and never written after the pong', async () => {
    const clock = manualClock()
    const c = await connected(NEW)
    const s = await stored(c, { clock })
    c.pongs.manual = true
    typeAWindow(c)
    await until(() => c.pongs.queued.length === 1, 'a ping to answer')
    const said = s.press.press(KEY)
    await tick(20)
    clock.advance(PICTURE_KEY_WINDOW_MS)
    await expect(said).resolves.toBe('expired')
    c.answer()
    await tick(60)
    expect(c.keys()).toEqual([])
    // It never left, so the turn can end.
    expect(s.press.settle()).toBe(false)
  })

  it('a press made after the deadline presses nothing', async () => {
    const clock = manualClock()
    const c = await connected(NEW)
    const s = await stored(c, { clock })
    clock.advance(PICTURE_KEY_WINDOW_MS - 1)
    clock.advance(1)
    await expect(s.press.press(KEY)).resolves.toBe('expired')
    await tick(30)
    expect(c.keys()).toEqual([])
  })

  it('a key written in time is not recalled by the deadline passing later; the timer goes with the press', async () => {
    const clock = manualClock()
    const c = await connected(NEW)
    const s = await stored(c, { clock })
    await expect(s.press.press(KEY)).resolves.toBe('sent')
    await until(() => c.keys().length === 1, 'the key')
    expect(s.press.settle()).toBe(true)
    expect(clock.pending()).toBe(0)
    clock.advance(PICTURE_KEY_WINDOW_MS * 2)
    await tick(20)
    expect(c.keys()).toHaveLength(1)
  })
})

describe('file.done ends the turn of the picture, from the connection that sent it', () => {
  it('one frame {t, put}, once, to a holder that offers picture', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    expect(c.conn.picture).toBe(true)
    s.press.done()
    s.press.done()
    await until(() => c.json().some((m) => m.t === 'file.done'), 'file.done')
    await tick(20)
    expect(c.json().filter((m) => m.t === 'file.done')).toEqual([{ t: 'file.done', put: s.put }])
  })

  it('a holder that offers no picture (an older one) is sent none', async () => {
    const c = await connected(OLD)
    const s = await stored(c)
    expect(c.conn.picture).toBe(false)
    s.press.done()
    await tick(30)
    expect(c.json().filter((m) => m.t === 'file.done')).toEqual([])
  })

  it('a closed connection is sent none', async () => {
    const c = await connected(NEW)
    const s = await stored(c)
    c.conn.close()
    s.press.done()
    await tick(30)
    expect(c.json().filter((m) => m.t === 'file.done')).toEqual([])
  })
})

describe('the closed answers of the holder', () => {
  async function refused(c: Connected, error: Json): Promise<unknown> {
    const put = c.conn.putFile('paste-1.png', Buffer.from('x')).catch((e: unknown) => e)
    await until(() => c.json().some((m) => m.t === 'file.put'), 'file.put')
    c.send({ t: 'error', re: c.json().find((m) => m.t === 'file.put')!.id, ...error })
    return put
  }

  it('no-reader carries its closed word, and only one of the four', async () => {
    for (const why of ['path-too-long', 'not-private', 'in-the-way', 'io']) {
      const c = await connected(NEW)
      const err = await refused(c, { code: 'no-reader', text: 'this session could not be given pictures', why })
      expect(err).toMatchObject({ code: 'no-reader', why })
    }
  })

  it('a word that is not on the list, or a why on another answer, is dropped; the text is the holder\'s and stays out of the answer', async () => {
    const c = await connected(NEW)
    const odd = await refused(c, { code: 'no-reader', text: 'x', why: '/etc/passwd' })
    expect(odd).toMatchObject({ code: 'no-reader' })
    expect((odd as { why?: unknown }).why).toBeUndefined()
    const c2 = await connected(NEW)
    const other = await refused(c2, { code: 'busy', text: 'another picture is being taken', why: 'io' })
    expect(other).toMatchObject({ code: 'busy' })
    expect((other as { why?: unknown }).why).toBeUndefined()
  })
})
