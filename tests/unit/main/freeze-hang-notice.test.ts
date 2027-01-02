// 2.1.3-beta.37 (crash recovery phase 1, part 4): the next start turns the
// heartbeat the last run left into one notice, only on evidence: a stall (or
// a window span) the worker saw, 5 s or more (30 s when the app was
// quitting). A heartbeat with no stall gives nothing however old it is. The
// words are the plan's: "Not responding 9 min from 01:54. F: did not
// answer." Pure: heartbeats are written out here; then the window's span
// (question 7) through the coordinator to the heartbeat and the notice.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { EventEmitter } from 'node:events'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const N = await import('../../../src/main/hang-notice')
const ops = await import('../../../src/main/main-thread-ops')
const WW = await import('../../../src/main/window-watch')

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const W = createRequire(join(SRC, 'x.js'))('./freeze-watchdog-worker.cjs') as {
  createCoordinator: (deps: Record<string, unknown>) => { start(): void; look(): void; onMessage(m: unknown): void; stop(): void }
}

const at = (h: number, m: number, s: number, day = 12) => new Date(2026, 11, day, h, m, s).getTime()

describe('R5: the heartbeat gap and the record make one notice', () => {
  const hb = (over: Record<string, unknown> = {}) => ({
    v: 1, at: at(2, 3, 2), pid: 4242, startedAt: at(1, 0, 0), app: '2.1.3', beatAt: at(1, 54, 26), quit: false,
    stall: { sinceMs: at(1, 54, 26), call: 'fsyncSync', file: 'session-state.json', drive: 'F:', ops: ['ipc session:save', 'write of session-state.json'] },
    drives: [{ drive: 'F:', ok: false, sinceMs: at(1, 54, 27) }, { drive: 'C:', ok: true, sinceMs: at(1, 0, 0) }],
    failed: ['F:'],
    ...over,
  })

  it('a stall since 01:54:26, the last heartbeat at 02:03:02, F: failed', () => {
    const n = N.noticeOf(hb(), at(9, 0, 0))
    expect(n?.text).toBe('Not responding 9 min from 01:54. F: did not answer.')
    expect(n).toMatchObject({ fromMs: at(1, 54, 26), ms: 516_000, drives: ['F:'] })
    expect(JSON.parse(n!.line)).toEqual({
      v: 2, kind: 'gap', at: new Date(at(1, 54, 26)).toISOString(), atMs: at(1, 54, 26), ms: 516_000,
      call: 'fsyncSync', file: 'session-state.json', drive: 'F:', ops: ['ipc session:save', 'write of session-state.json'], failed: ['F:'], app: '2.1.3',
    })
    expect(n!.report).toContain('fsyncSync of session-state.json (F:)')
    expect(n!.report).toContain('Drives that did not answer: F:')
  })

  it('with no failed probe: the length and the time alone', () => {
    expect(N.noticeOf(hb({ failed: [] }), at(9, 0, 0))?.text).toBe('Not responding 9 min from 01:54.')
  })

  it('two drives; another day; seconds and hours', () => {
    expect(N.noticeOf(hb({ failed: ['F:', 'D:'] }), at(9, 0, 0))?.text).toBe('Not responding 9 min from 01:54. F: and D: did not answer.')
    expect(N.noticeOf(hb({ failed: [] }), at(9, 0, 0, 13))?.text).toBe('Not responding 9 min from 12 Dec 01:54.')
    expect(N.noticeOf(hb({ at: at(1, 55, 6), failed: [] }), at(9, 0, 0))?.text).toBe('Not responding 40 s from 01:54.')
    expect(N.noticeOf(hb({ at: at(3, 54, 26), failed: [] }), at(9, 0, 0))?.text).toBe('Not responding 2 h from 01:54.')
    expect(N.lengthWords(99 * 60_000)).toBe('99 min')
    expect(N.drivesWords(['F:', 'D:', 'E:'])).toBe('F:, D: and E:')
  })
})

describe('no notice without evidence', () => {
  it('no stall: nothing, however old (a sleep, a power cut, a plain crash, a normal quit)', () => {
    const plain = { v: 1, at: at(2, 3, 2), pid: 1, app: '2.1.3', quit: false, drives: [], failed: [] }
    expect(N.noticeOf(plain, at(2, 3, 2) + 30 * 86_400_000)).toBeNull()
    expect(N.noticeOf({ ...plain, quit: true }, at(9, 0, 0))).toBeNull()
    expect(N.noticeOf(null, at(9, 0, 0))).toBeNull()
    expect(N.noticeOf({ v: 2, at: 1, stall: { sinceMs: 0 } }, at(9, 0, 0))).toBeNull()
    expect(N.noticeOf('nonsense', at(9, 0, 0))).toBeNull()
  })

  it('a stall under 5 s: nothing; 5 s: the notice', () => {
    const s = (ms: number) => ({ v: 1, at: at(2, 0, 0), app: '2.1.3', quit: false, stall: { sinceMs: at(2, 0, 0) - ms }, failed: [] })
    expect(N.noticeOf(s(4_900), at(9, 0, 0))).toBeNull()
    expect(N.noticeOf(s(5_000), at(9, 0, 0))?.text).toBe('Not responding 5 s from 01:59.')
  })

  it('G3: quitting, a stall of 5 s gives no notice; one of 30 s does', () => {
    const q = (ms: number) => ({ v: 1, at: at(2, 0, 0), app: '2.1.3', quit: true, stall: { sinceMs: at(2, 0, 0) - ms }, failed: [] })
    expect(N.noticeOf(q(5_000), at(9, 0, 0))).toBeNull()
    expect(N.noticeOf(q(29_000), at(9, 0, 0))).toBeNull()
    expect(N.noticeOf(q(30_000), at(9, 0, 0))?.text).toBe('Not responding 30 s from 01:59.')
  })

  it('only checked, bounded fields ride in it: no folder, no control character', () => {
    const n = N.noticeOf({
      v: 1, at: at(2, 0, 0), app: '2.1.3\u0007', quit: false,
      stall: { sinceMs: at(1, 59, 0), call: 'readFileSync', file: 'a\nb.json', drive: 'F:', ops: [42, 'ipc x'] },
      failed: ['F:', 7, 'x'.repeat(200)],
    }, at(9, 0, 0))
    expect(n?.drives).toEqual(['F:', 'x'.repeat(40)])
    expect(n?.report).toContain('readFileSync of ab.json (F:)')
    expect(JSON.parse(n!.line).ops).toEqual(['ipc x'])
    expect(n!.report).not.toMatch(/[\u0000-\u0009\u000b-\u001f]/)
  })
})

describe('G9: the window not answering (question 7)', () => {
  it('window-watch tells the listener when a span begins and ends', () => {
    let t = 1_000
    WW._resetWindowWatchForTest(() => t)
    const told: Array<number | null> = []
    WW.setWindowSpanListener((s) => told.push(s))
    const win = new EventEmitter()
    WW.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    t += 7_000
    win.emit('responsive')
    expect(told).toEqual([1_000, null])
    WW._resetWindowWatchForTest()
  })

  it('a span reaches the heartbeat, and the app ended during it gives the next start its notice', () => {
    let t = at(1, 50, 0)
    const i32 = new Int32Array(new SharedArrayBuffer(ops.HANG_LABEL_BYTES), 0, ops.HANG_LABEL.ints)
    const puts: string[] = []
    const co = W.createCoordinator({
      shared: i32, calls: [], now: () => t, post: () => {}, platform: 'win32',
      logDir: 'C:\\logs', logDrive: 'C:', heartbeatPath: 'C:\\run\\hang-heartbeat.json', heartbeatDrive: 'C:',
      watched: [{ drive: 'C:', folder: 'C:\\logs' }], app: '2.1.3', pid: 1, startedAt: t, stackOff: 'a stable build',
      makeIo: (_d: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Record<string, unknown>) => { if (job.op === 'put') puts.push(String(job.text)); onAnswer({ id: job.id, ok: true }) },
        terminate: () => {},
      }),
    })
    co.start()
    co.onMessage({ kind: 'window', sinceMs: t })
    for (let x = 0; x < 40; x++) { t += 250; Atomics.add(i32, ops.HANG_LABEL.beat, 1); co.look() }
    const last = JSON.parse(puts[puts.length - 1])
    expect(last.window).toEqual({ sinceMs: at(1, 50, 0) })
    expect(last.stall).toBeUndefined()
    expect(N.noticeOf(last, at(9, 0, 0))?.text).toBe('Not responding 10 s from 01:50.')
    co.onMessage({ kind: 'window', sinceMs: null })
    expect(JSON.parse(puts[puts.length - 1]).window).toBeUndefined()
    co.stop()
  })
})

describe('G2: a wait on the user is no hang and gives no notice', () => {
  it('the beat still while the error box is open: no hang line, no stall in the heartbeat', () => {
    let t = at(1, 0, 0)
    const i32 = new Int32Array(new SharedArrayBuffer(ops.HANG_LABEL_BYTES), 0, ops.HANG_LABEL.ints)
    const lines: string[] = []
    const puts: string[] = []
    const co = W.createCoordinator({
      shared: i32, calls: [], now: () => t, post: () => {}, platform: 'win32',
      logDir: 'C:\\logs', logDrive: 'C:', heartbeatPath: 'C:\\run\\hang-heartbeat.json', heartbeatDrive: 'C:',
      watched: [{ drive: 'C:', folder: 'C:\\logs' }], app: '2.1.3', pid: 1, startedAt: t, stackOff: 'a stable build',
      makeIo: (_d: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Record<string, unknown>) => {
          if (job.op === 'put') puts.push(String(job.text))
          if (job.op === 'append') lines.push(String(job.line))
          onAnswer({ id: job.id, ok: true })
        },
        terminate: () => {},
      }),
    })
    co.start()
    Atomics.or(i32, ops.HANG_LABEL.flags, ops.HANG_LABEL.userWait)
    for (let x = 0; x < 400; x++) { t += 250; co.look() }
    expect(lines.filter((l) => l.includes('"kind":"hang"'))).toEqual([])
    expect(puts.every((p) => JSON.parse(p).stall === undefined)).toBe(true)
    expect(N.noticeOf(JSON.parse(puts[puts.length - 1]), t)).toBeNull()
    co.stop()
  })
})
