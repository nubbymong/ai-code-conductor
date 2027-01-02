/**
 * A replay after a gap is sent whole (#848): the window keeps its newest 1,000 lines and main's copy
 * (src/main/session-copy.ts) the rest, so the helper's terminal cuts nothing. The line saying earlier output is no
 * longer held goes first, then every byte the holder still holds: no cursor move, no clear of the scrollback. A
 * take-over that reported a gap says so to the copy; an attach again after a dropped link does not (the copy already
 * holds what came before).
 *
 * PURE: the real HelperPty and HolderConnection against the fake holder, in memory, on vitest's clock (setTimeout and
 * clearTimeout only). The terminal's output goes through the app's own pipeline (session-output.ts) to a window that
 * only records it, so what the copy holds is compared with what the window was sent.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import { HolderConnection, HolderError } from '../../../src/main/session-helper/connection'
import { HelperPty, setReplayAtHolderSizeNotice, setReplayGapNotice, type HelperPtyDriver } from '../../../src/main/session-helper/helper-pty'
import { heldSessionId } from '../../../src/main/session-helper/protocol'
import { emitSessionOutput } from '../../../src/main/session-output'
import { beginCopy, copyGap, copyHolderSize, copyOf, releaseCopy } from '../../../src/main/session-copy'
import { FakeHolder } from './session-helper-fake-holder'
import type { ReplayAtHolderSize, ReplayOver } from '../../../src/shared/replay-at-holder-size'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('node-pty is not used in this file') } }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const CANCEL = '\x18'
const ATTRIBUTE_RESET = '\x1b[0m'
const NOTICE = '[Earlier output of this terminal is no longer held, so it is not shown.]'

interface Rig {
  h: FakeHolder
  p: HelperPty
  app: string
  /** Each chunk the window was sent, in order. */
  sent: string[]
  /** Each gap the helper's terminal said. */
  gaps: string[]
  logs: string[]
  conns: HolderConnection[]
  told: Array<ReplayAtHolderSize | ReplayOver>
}

const folders: string[] = []
const rigs: Rig[] = []
let n = 0

beforeEach(() => {
  setReplayAtHolderSizeNotice((sessionId, notice) => {
    const r = rigs.find((x) => x.app === sessionId)
    r?.told.push(notice)
    // As the app: the word that the old screen is over is no size, so the copy is not told it.
    if (!('over' in notice)) copyHolderSize(sessionId, notice)
    return true
  })
  setReplayGapNotice((sessionId) => {
    rigs.find((x) => x.app === sessionId)?.gaps.push(sessionId)
    copyGap(sessionId)
  })
})

afterEach(async () => {
  setReplayAtHolderSizeNotice(undefined)
  setReplayGapNotice(undefined)
  vi.useRealTimers()
  for (const r of rigs.splice(0)) {
    releaseCopy(r.app)
    r.h.vanish()
    for (const c of r.conns) c.close()
  }
  await new Promise((res) => setTimeout(res, 10))
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

function fakeDirect(): IPty {
  return { pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} } as unknown as IPty
}

/** A take-over of one fake holder (set up in `before`) by a tab `cols` by `rows`, its output sent through the
 *  app's pipeline, with a copy begun as pty:spawn begins one. */
function rig(o: { cols: number; rows: number; before: (h: FakeHolder) => void }): Rig {
  const store = mkdtempSync(join(tmpdir(), 'aicc-replay-whole-'))
  folders.push(store)
  const app = `abcdef0123456789abcdef${String(n++ % 100).padStart(2, '0')}`
  const h = new FakeHolder(heldSessionId(app), app, store)
  o.before(h)
  const conns: HolderConnection[] = []
  const logs: string[] = []
  const driver: HelperPtyDriver = {
    hold: async () => { h.writeRecord(); return h.record() },
    connect: async (record) => {
      const c = await HolderConnection.open({
        record,
        os: 'windows',
        openStream: async () => {
          if (h.gone || h.ended) throw new HolderError('io', 'no holder at that endpoint')
          return h.connect()
        },
        replyTimeoutMs: 2000,
        pingEveryMs: 0,
        screen: true,
      })
      conns.push(c)
      return c
    },
    direct: fakeDirect,
    ending: () => {},
    attachedChanged: () => {},
    log: (m) => logs.push(m),
    now: () => 1_000_000,
  }
  const p = new HelperPty({
    sid: h.sid,
    label: app,
    spec: { argv: ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'], cwd: 'C:\\Users\\someone', env: { Path: 'C:\\Windows' }, cols: o.cols, rows: o.rows },
    adopt: h.record(),
    driver,
  })
  const r: Rig = { h, p, app, sent: [], gaps: [], logs, conns, told: [] }
  beginCopy(app, o.cols, o.rows)
  const win = { isDestroyed: () => false, webContents: { send: (_c: string, d: unknown) => { r.sent.push(String(d)) } } }
  p.onData((d) => { emitSessionOutput(win, app, d) })
  rigs.push(r)
  return r
}

const onFakeClock = (body: () => Promise<void>) => async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await body()
  } finally {
    vi.useRealTimers()
  }
}
async function settle(cond: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 2000; i++) {
    if (cond()) return
    await new Promise<void>((res) => setImmediate(res))
    await vi.advanceTimersByTimeAsync(0)
  }
  throw new Error(`timed out waiting for ${what}`)
}
const turns = async (k = 50) => { for (let i = 0; i < k; i++) await new Promise<void>((res) => setImmediate(res)) }

/** A holder whose terminal runs, its ring `ring`, offering the screen reads, at `cols` by `rows`. */
const running = (ring: string, cols: number, rows: number) => (h: FakeHolder) => {
  h.launch = { t: 'term.launch' }
  h.child = 'running'
  h.ring = Buffer.from(ring, 'utf8')
  h.caps = [...h.caps, 'screen']
  h.size = { cols, rows }
}
const heldFrom = (lost: number, ring: string, cols: number, rows: number) => (h: FakeHolder) => {
  running(ring, cols, rows)(h)
  h.ringStart = lost
}
/** `k` lines of 100 characters, numbered from 1. */
const lines = (k: number, from = 1) => Array.from({ length: k }, (_, i) => `line ${String(from + i).padStart(6, '0')} ${'a'.repeat(88)}\r\n`).join('')

/** More than a tab keeps and close to what the ring holds: 18,000 lines. */
const RING = lines(18_000, 8_000)
const PIECE = `${CANCEL}${ATTRIBUTE_RESET}${NOTICE}\r\n${RING}`
const kept = (r: Rig) => copyOf(r.app)!.parts.map((p) => p.text).join('')

describe('a take-over whose holder no longer holds the start of the output', () => {
  it('at the tab\'s own size: the line saying so, then every byte held, no cursor move and no scrollback clear; the copy is what was sent, and says gap', onFakeClock(async () => {
    const r = rig({ cols: 103, rows: 27, before: heldFrom(5000, RING, 103, 27) })
    await settle(() => r.sent.join('').length >= PIECE.length, 'the replay')
    await turns()
    expect(r.sent).toEqual([PIECE])
    expect(r.gaps).toEqual([r.app])
    expect(kept(r)).toBe(r.sent.join(''))
    expect(copyOf(r.app)!.word).toBe('gap')
    expect(r.logs.filter((l) => l.includes('not shown either'))).toEqual([])
  }))

  it('at another size than the holder\'s: at once, the tab is told the holder\'s size and the whole length, and the copy draws it there', onFakeClock(async () => {
    const r = rig({ cols: 93, rows: 27, before: heldFrom(5000, RING, 103, 27) })
    await settle(() => r.p.isAttached, 'the attach')
    await turns()
    await settle(() => r.sent.length > 0, 'the replay')
    await turns()
    expect(r.sent).toEqual([PIECE])
    expect(r.told).toEqual([{ cols: 103, rows: 27, length: PIECE.length }])
    expect(kept(r)).toBe(PIECE)
    expect(copyOf(r.app)!.parts.every((p) => p.asIs && p.cols === 103 && p.rows === 27)).toBe(true)
    expect(copyOf(r.app)!.word).toBe('gap')
  }))
})

describe('an attach again that lost the middle', () => {
  it('the line goes on the start of its own line, then every byte held; the copy keeps what came before and says no gap', onFakeClock(async () => {
    const r = rig({ cols: 103, rows: 27, before: running('first\r\n', 103, 27) })
    await settle(() => r.sent.join('') === 'first\r\n', 'the take-over')
    await turns()
    r.h.fallBehind()
    // Nobody attached: the program writes on, and the ring forgets part of what the tab was never shown.
    const lost = 'x'.repeat(3000)
    r.h.output(lost)
    r.h.output(`\r\n${lines(200)}`)
    r.h.forget(Buffer.byteLength('first\r\n') + lost.length)
    await settle(() => r.sent.length > 1 && r.sent.join('').endsWith(lines(1, 200)), 'the attach again')
    await turns()
    expect(r.sent.slice(1).join('')).toBe(`${CANCEL}${ATTRIBUTE_RESET}\r\n${NOTICE}\r\n\r\n${lines(200)}`)
    expect(r.gaps).toEqual([])
    expect(copyOf(r.app)!.word).toBe('whole')
    expect(kept(r)).toBe(r.sent.join(''))
  }))
})

describe('a take-over with nothing lost', () => {
  it('20,000 lines the ring holds whole: shown whole, with no line and no gap, and the copy is what was sent', onFakeClock(async () => {
    const whole = Array.from({ length: 20_000 }, (_, i) => `line ${i + 1}\r\n`).join('')
    const r = rig({ cols: 103, rows: 27, before: running(whole, 103, 27) })
    await settle(() => r.sent.join('').length >= whole.length, 'the replay')
    await turns()
    // A whole replay is not held: it comes in the chunks the holder sends.
    expect(r.sent.join('')).toBe(whole)
    expect(r.gaps).toEqual([])
    expect(copyOf(r.app)!.word).toBe('whole')
    expect(kept(r)).toBe(whole)
  }))
})
