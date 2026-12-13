// 2.1.3-beta.37 (crash recovery phase 1, part 3): every drive the app keeps
// its files on is probed from an io worker of its own, 1 s deadline, so a
// drive that stops answering is written down with main free too, and again
// when it answers; and the record waits in memory while the log folder's own
// drive does not answer. The worker's coordinator with a clock of its own, a
// beat that moves while main is free, and stand-in io workers: one answers
// at once, a stuck one answers only when the test lets it. Then the io
// worker's own jobs on the real file system, in a temp folder.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const ops = await import('../../../src/main/main-thread-ops')

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const req = createRequire(join(SRC, 'x.js'))
type Coordinator = { start(): void; look(): void; onMessage(m: unknown): void; stop(): void; drives(): Array<{ drive: string; ok: boolean; busy: boolean }> }
const W = req('./freeze-watchdog-worker.cjs') as {
  createCoordinator: (deps: Record<string, unknown>) => Coordinator
  boundLine: (obj: Record<string, unknown>) => string
  DEADLINE_MS: number
  LOOK_MS: number
  TICK_LOOKS: number
  LATE_MS: number
  BOOT_MS: number
  MAX_APPEND_CHARS: number
  MAX_LINE_CHARS: number
}
const IO = req('./hang-io-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown, hooks: boolean) => Record<string, unknown> }

type Job = Record<string, unknown> & { id: number; op: string }
interface StandIn { drive: string; jobs: Job[]; terminated: boolean; answer: (job: Job) => void }

let t = 0
let i32: Int32Array
let made: StandIn[] = []
let stuck = new Set<string>()
let written: Array<Record<string, unknown>> = []
let posted: Array<Record<string, unknown>> = []

function coordinator(over: Record<string, unknown> = {}): Coordinator {
  return W.createCoordinator({
    shared: i32, calls: [], now: () => t, post: (m: Record<string, unknown>) => { posted.push(m) }, platform: 'win32',
    logDir: 'L:\\logs', logDrive: 'L:', heartbeatPath: null, heartbeatDrive: null,
    watched: [{ drive: 'L:', folder: 'L:\\logs' }, { drive: 'F:', folder: 'F:\\resources' }],
    app: '2.1.3', pid: 7, startedAt: 0, stackOff: 'a stable build',
    makeIo: (drive: string, onAnswer: (m: unknown) => void) => {
      const io: StandIn = {
        drive, jobs: [], terminated: false,
        answer: (job) => {
          if (job.op === 'append') written.push(JSON.parse(String(job.line)))
          onAnswer({ id: job.id, ok: true })
        },
      }
      // A drive stuck when its worker is made stays stuck for that worker:
      // the one made after it answers at once.
      const holds = stuck.has(drive)
      made.push(io)
      return {
        send: (job: Job) => { io.jobs.push(job); if (!holds) io.answer(job) },
        terminate: () => { io.terminated = true },
      }
    },
    ...over,
  })
}

/** `ms` of looks, 250 ms apart; the beat moves unless main is held. */
function looks(co: Coordinator, ms: number, held = false) {
  for (let x = 0; x < ms; x += 250) {
    t += 250
    if (!held) Atomics.add(i32, ops.HANG_LABEL.beat, 1)
    co.look()
  }
}

const ioOf = (drive: string) => made.filter((m) => m.drive === drive)

beforeEach(() => {
  t = 1_000_000
  i32 = new Int32Array(new SharedArrayBuffer(ops.HANG_LABEL_BYTES), 0, ops.HANG_LABEL.ints)
  made = []
  stuck = new Set()
  written = []
  posted = []
})
afterEach(() => { ops._resetMainThreadOpsForTest() })

describe('R3: a drive that does not answer is named while main is free, and again when it answers', () => {
  it('F: stops: a drive line at the 1 s deadline, main free; no second probe while one waits; released: answered again, with its time', () => {
    stuck.add('F:')
    const co = coordinator()
    co.start()
    const asked = ioOf('F:')[0].jobs[0]
    expect(asked.op).toBe('stat')
    const askedAt = t
    looks(co, W.DEADLINE_MS)
    expect(written).toEqual([{ v: 2, kind: 'drive', at: new Date(askedAt).toISOString(), atMs: askedAt, drive: 'F:', ok: false, mainHeld: false, app: '2.1.3' }])
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    expect(Atomics.load(i32, ops.HANG_LABEL.logStuck)).toBe(0)
    expect(posted).toContainEqual({ kind: 'said', text: '[freeze] F: is not answering' })
    // Ten more seconds of 5 s ticks: still the one stat, none asked again.
    looks(co, 10_000)
    expect(ioOf('F:')[0].jobs.map((j) => j.op)).toEqual(['stat'])
    // It answers.
    const back = t
    ioOf('F:')[0].answer(asked)
    expect(written[1]).toEqual({ v: 2, kind: 'drive', at: new Date(back).toISOString(), atMs: back, drive: 'F:', ok: true, downMs: back - askedAt, app: '2.1.3' })
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(0)
    // Its worker is thrown away; the next probe gets a new one.
    expect(ioOf('F:')[0].terminated).toBe(true)
    stuck.delete('F:')
    looks(co, 5_000)
    expect(ioOf('F:')).toHaveLength(2)
    expect(ioOf('F:')[1].jobs.map((j) => j.op)).toContain('stat')
    co.stop()
  })

  it('a stat is of a new name each time, inside the watched folder', () => {
    const co = coordinator()
    co.start()
    looks(co, 10_000)
    const stats = ioOf('F:')[0].jobs.filter((j) => j.op === 'stat')
    expect(stats.length).toBeGreaterThanOrEqual(3)
    expect(new Set(stats.map((j) => j.name)).size).toBe(stats.length)
    expect(stats.every((j) => j.folder === 'F:\\resources')).toBe(true)
    co.stop()
  })

  it('a drive that stops while main is held says so: mainHeld true, and the stall\'s heartbeat names it as failed', () => {
    const puts: string[] = []
    let fStops = false
    const co = coordinator({
      heartbeatPath: 'H:\\run\\hang-heartbeat.json', heartbeatDrive: 'H:',
      makeIo: (drive: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Job) => {
          if (job.op === 'put') puts.push(String(job.text))
          if (job.op === 'append') written.push(JSON.parse(String(job.line)))
          if (drive === 'F:' && fStops) return
          onAnswer({ id: job.id, ok: true })
        },
        terminate: () => {},
      }),
    })
    co.start()
    looks(co, 10_000)
    fStops = true
    looks(co, 9_000, true)
    const down = written.find((l) => l.kind === 'drive' && l.ok === false)
    expect(down).toMatchObject({ drive: 'F:', mainHeld: true })
    const last = JSON.parse(puts[puts.length - 1])
    expect(last.stall).toBeDefined()
    expect(last.failed).toEqual(['F:'])
    co.stop()
  })
})

describe('R4: the log folder on the dead drive: the record waits in memory, then is written in order', () => {
  it('nothing reaches the file while L: does not answer; released: the first and the newest of the stall, in order, held', () => {
    stuck.add('L:')
    const co = coordinator()
    co.start()
    const first = ioOf('L:')[0]
    looks(co, W.DEADLINE_MS)
    expect(Atomics.load(i32, ops.HANG_LABEL.logStuck)).toBe(1)
    // A stall begins and lasts 95 s: lines 1 (2 s), 2 (32 s), 3 (62 s), 4 (92 s).
    looks(co, 1_000)
    looks(co, 95_000, true)
    expect(first.jobs.map((j) => j.op)).toEqual(['stat'])
    expect(written).toEqual([])
    // It answers.
    stuck.delete('L:')
    first.answer(first.jobs[0])
    expect(first.terminated).toBe(true)
    const hang = written.filter((l) => l.kind === 'hang')
    expect(hang.map((l) => l.n)).toEqual([1, 4])
    expect(hang.every((l) => l.held === true)).toBe(true)
    expect(written.map((l) => `${l.kind}:${l.kind === 'hang' ? l.n : l.ok}`)).toEqual(['drive:false', 'hang:1', 'hang:4', 'drive:true'])
    expect(written[0].held).toBe(true)
    expect(written[3].held).toBeUndefined()
    co.stop()
  })

  it('at most 64 lines wait', () => {
    stuck.add('L:')
    const co = coordinator()
    co.start()
    looks(co, W.DEADLINE_MS)
    for (let i = 0; i < 100; i++) co.onMessage({ kind: 'append', file: 'freezes.jsonl', line: JSON.stringify({ v: 1, i }) })
    stuck.delete('L:')
    const first = ioOf('L:')[0]
    first.answer(first.jobs[0])
    expect(written.length).toBeLessThanOrEqual(65)
    expect(written[written.length - 2]).toEqual({ v: 1, i: 99 })
    co.stop()
  })

  it('a line from main goes only to the two files of the log folder, as it was handed', () => {
    const lines: string[] = []
    const co = coordinator({
      makeIo: (_d: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Job) => { if (job.op === 'append') lines.push(`${job.file}|${job.line}`); onAnswer({ id: job.id, ok: true }) },
        terminate: () => {},
      }),
    })
    co.start()
    co.onMessage({ kind: 'append', file: 'freezes.jsonl', line: '{"v":1,"a":1}' })
    co.onMessage({ kind: 'append', file: 'freeze-counts.jsonl', line: '{"v":1,"b":1}' })
    co.onMessage({ kind: 'append', file: '..\\..\\evil.txt', line: 'x' })
    expect(lines).toEqual(['L:\\logs\\freezes.jsonl|{"v":1,"a":1}', 'L:\\logs\\freeze-counts.jsonl|{"v":1,"b":1}'])
    co.stop()
  })
})

/** Stand-in io workers that boot: one in `booting` is not up until its test calls up()
 *  (the 'online' event); one in `stuck` never answers once it is up; any other
 *  answers at once. A booting worker's first job answers when the test says. */
interface Boot { drive: string; terminated: boolean; jobs: Job[]; up: () => void; answer: () => void }
let boots: Boot[] = []
function bootingMake(booting: string[], stickAfterUp: string[] = []) {
  return (drive: string, onAnswer: (m: unknown) => void, _onGone: () => void, onOnline: () => void) => {
    let booted = !booting.includes(drive)
    const b: Boot = {
      drive, terminated: false, jobs: [],
      up: () => { booted = true; onOnline() },
      answer: () => { for (const j of b.jobs.splice(0)) { if (j.op === 'append') written.push(JSON.parse(String(j.line))); onAnswer({ id: j.id, ok: true }) } },
    }
    boots.push(b)
    return {
      booting: booting.includes(drive),
      send: (job: Job) => { b.jobs.push(job); if (booted && !stickAfterUp.includes(drive)) b.answer() },
      terminate: () => { b.terminated = true },
    }
  }
}
const bootOf = (drive: string) => boots.filter((b) => b.drive === drive)

describe('R7: a drive is judged by its own time, not by its worker\'s boot or by a late look', () => {
  beforeEach(() => { boots = [] })

  it('a worker whose thread is still starting is no stuck drive, main held or not; once up and answering, no line at all', () => {
    const co = coordinator({ makeIo: bootingMake(['F:']) })
    co.start()
    const f = bootOf('F:')[0]
    // 1.5 s of boot (longer than the 1 s deadline), main held for it.
    looks(co, 1_500, true)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(0)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(0)
    // The thread comes up, and the drive answers 100 ms on.
    f.up()
    t += 100
    f.answer()
    looks(co, 3_000, true)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    const hang = written.filter((l) => l.kind === 'hang')
    expect(hang.length).toBeGreaterThanOrEqual(1)
    expect((hang[0].drives as Array<{ drive: string; ok: boolean }>).find((d) => d.drive === 'F:')).toMatchObject({ ok: true })
    co.stop()
  })

  it('a worker that is up and does not answer is a stuck drive one second after it came up, not after it was asked', () => {
    const co = coordinator({ makeIo: bootingMake(['F:'], ['F:']) })
    co.start()
    const f = bootOf('F:')[0]
    looks(co, 1_500)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    const upAt = t
    f.up()
    looks(co, 750)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    looks(co, 500)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([{ v: 2, kind: 'drive', at: new Date(upAt).toISOString(), atMs: upAt, drive: 'F:', ok: false, mainHeld: false, app: '2.1.3' }])
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    co.stop()
  })

  it('a thread that is not up in BOOT_MS is thrown away and its job sent to a new one; nothing is said of the drive', () => {
    const co = coordinator({ makeIo: bootingMake(['F:']) })
    co.start()
    looks(co, W.BOOT_MS - 250)
    expect(bootOf('F:')).toHaveLength(1)
    looks(co, 500)
    expect(bootOf('F:')[0].terminated).toBe(true)
    expect(bootOf('F:')).toHaveLength(2)
    expect(bootOf('F:')[1].jobs.map((j) => j.op)).toEqual(['stat'])
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(0)
    co.stop()
  })

  it('a look that comes a second or more after the one before cannot judge a drive: only one look\'s time counts toward its deadlines', () => {
    stuck.add('F:')
    const co = coordinator()
    co.start()
    t += 1_500
    Atomics.add(i32, ops.HANG_LABEL.beat, 1)
    co.look()
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    // The late look counted LOOK_MS, not its 1.5 s and not none: one look
    // short of the deadline after it, the drive is not marked yet...
    looks(co, W.DEADLINE_MS - 2 * W.LOOK_MS)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    // ...and the next look reaches DEADLINE_MS. A late look that set every
    // deadline going again would be a look short here.
    looks(co, W.LOOK_MS)
    expect(written.filter((l) => l.kind === 'drive').map((l) => [l.drive, l.ok])).toEqual([['F:', false]])
    co.stop()
  })

  it('a drive stopped while every look is a second late is still marked: each late look takes only the starved part off', () => {
    stuck.add('F:')
    const co = coordinator()
    co.start()
    // Each look comes LOOK_MS and a second after the one before.
    const late = () => { t += W.LOOK_MS + 1_000; Atomics.add(i32, ops.HANG_LABEL.beat, 1); co.look() }
    const needed = W.DEADLINE_MS / W.LOOK_MS
    for (let n = 1; n < needed; n++) late()
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    late()
    expect(written.filter((l) => l.kind === 'drive').map((l) => [l.drive, l.ok])).toEqual([['F:', false]])
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    co.stop()
  })
})

describe('R8: a drive that is only now stopping is counted for the quit', () => {
  it('a job held a quarter second, not yet a second: late, not stuck; then stuck, no longer late', () => {
    stuck.add('F:')
    const co = coordinator()
    co.start()
    looks(co, W.LATE_MS - 250)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(0)
    looks(co, 500)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(1)
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(0)
    expect(Atomics.load(i32, ops.HANG_LABEL.logStuck)).toBe(0)
    looks(co, 750)
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(0)
    co.stop()
  })

  it('the log folder\'s drive late counts as a stuck log drive (a line to app.log would hold the end too); answered, it is not', () => {
    stuck.add('L:')
    const co = coordinator()
    co.start()
    const first = ioOf('L:')[0]
    looks(co, 500)
    expect(Atomics.load(i32, ops.HANG_LABEL.logStuck)).toBe(1)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(1)
    stuck.delete('L:')
    first.answer(first.jobs[0])
    looks(co, 250)
    expect(Atomics.load(i32, ops.HANG_LABEL.logStuck)).toBe(0)
    expect(Atomics.load(i32, ops.HANG_LABEL.late)).toBe(0)
    co.stop()
  })
})

describe('a line is written whole or not at all', () => {
  it('a line from main of MAX_APPEND_CHARS goes through as it was; one character more is not written, and app.log says so', () => {
    const lines: string[] = []
    const co = coordinator({
      makeIo: (_d: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Job) => { if (job.op === 'append') lines.push(String(job.line)); onAnswer({ id: job.id, ok: true }) },
        terminate: () => {},
      }),
    })
    co.start()
    const pad = W.MAX_APPEND_CHARS - JSON.stringify({ v: 1, pad: '' }).length
    const whole = JSON.stringify({ v: 1, pad: 'x'.repeat(pad) })
    expect(whole.length).toBe(W.MAX_APPEND_CHARS)
    co.onMessage({ kind: 'append', file: 'freeze-counts.jsonl', line: whole })
    expect(lines).toEqual([whole])
    co.onMessage({ kind: 'append', file: 'freeze-counts.jsonl', line: `${whole} ` })
    expect(lines).toHaveLength(1)
    expect(posted).toContainEqual({ kind: 'said', text: `[freeze] a line for freeze-counts.jsonl of ${W.MAX_APPEND_CHARS + 1} characters is over ${W.MAX_APPEND_CHARS}: not written` })
    co.stop()
  })

  it('the worker\'s own lines are at most MAX_LINE_CHARS, and still JSON that says what it is', () => {
    expect(W.MAX_LINE_CHARS).toBe(2048)
    const ops4 = Array.from({ length: 4 }, (_, i) => `${i}${'o'.repeat(95)}`)
    const big = {
      v: 2, kind: 'hang', at: '2026-12-13T01:54:00.000Z', atMs: 1, n: 1, ms: 2_030, call: 'readFileSync', file: 'f'.repeat(80), drive: 'F:',
      ops: ops4,
      drives: Array.from({ length: 8 }, (_, i) => ({ drive: `\\\\server${i}\\share${'s'.repeat(20)}`, ok: i % 2 === 0, sinceMs: 1_797_000_000_000, askedMsAgo: 4_000 })),
      stack: { blockedMs: 2_000, frames: Array.from({ length: 8 }, (_, i) => `frame${i} ${'z'.repeat(150)}`) },
      saidAtMs: 2, app: '2.1.3', pid: 7,
    }
    expect(JSON.stringify(big).length).toBeGreaterThan(W.MAX_LINE_CHARS)
    const out = W.boundLine(big)
    expect(out.length).toBeLessThanOrEqual(W.MAX_LINE_CHARS)
    expect(JSON.parse(out)).toMatchObject({ v: 2, kind: 'hang', at: '2026-12-13T01:54:00.000Z', n: 1, call: 'readFileSync', app: '2.1.3' })
    // Small lines pass untouched.
    const small = { v: 2, kind: 'drive', at: 'x', atMs: 1, drive: 'F:', ok: false, mainHeld: false, app: '2.1.3' }
    expect(W.boundLine(small)).toBe(JSON.stringify(small))
    // Even when no field can be shrunk, the line is a short one that still names its kind.
    const worst = W.boundLine({ ...big, call: 'c'.repeat(5_000), ops: [], drives: [] })
    expect(worst.length).toBeLessThanOrEqual(W.MAX_LINE_CHARS)
    expect(JSON.parse(worst)).toMatchObject({ v: 2, kind: 'hang', at: '2026-12-13T01:54:00.000Z', atMs: 1, ms: 2_030, app: '2.1.3' })
  })
})

describe('the e2e stuck drive (test hooks only)', () => {
  it('a held job on a drive of its own is counted for the quit, writes no drive line, and is never a stall\'s failed drive', () => {
    const puts: string[] = []
    let holdFor: string | null = null
    const co = coordinator({
      testHooks: true,
      heartbeatPath: 'L:\\logs\\hang-heartbeat.json', heartbeatDrive: 'L:',
      makeIo: (drive: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Job) => {
          if (job.op === 'put') puts.push(String(job.text))
          if (job.op === 'append') written.push(JSON.parse(String(job.line)))
          if (drive === 'test-stuck') { holdFor = String(job.path); return }
          onAnswer({ id: job.id, ok: true })
        },
        terminate: () => {},
      }),
    })
    co.start()
    looks(co, 1_000)
    co.onMessage({ kind: 'test-stick', path: '\\\\.\\pipe\\x' })
    expect(holdFor).toBe('\\\\.\\pipe\\x')
    looks(co, 2_000)
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    expect(written.filter((l) => l.kind === 'drive')).toEqual([])
    looks(co, 6_000, true)
    const last = JSON.parse(puts[puts.length - 1])
    expect(last.stall).toBeDefined()
    expect(last.failed).toEqual([])
    expect(last.drives.map((d: { drive: string }) => d.drive)).not.toContain('test-stuck')
    co.stop()
  })

  it('one that goes down inside a stall is not a failed drive of that stall either', () => {
    const puts: string[] = []
    const co = coordinator({
      testHooks: true,
      heartbeatPath: 'L:\\logs\\hang-heartbeat.json', heartbeatDrive: 'L:',
      makeIo: (drive: string, onAnswer: (m: unknown) => void) => ({
        send: (job: Job) => {
          if (job.op === 'put') puts.push(String(job.text))
          if (drive === 'test-stuck') return
          onAnswer({ id: job.id, ok: true })
        },
        terminate: () => {},
      }),
    })
    co.start()
    looks(co, 1_000)
    looks(co, 2_500, true)
    co.onMessage({ kind: 'test-stick', path: 'y' })
    looks(co, 6_000, true)
    const last = JSON.parse(puts[puts.length - 1])
    expect(last.stall).toBeDefined()
    expect(Atomics.load(i32, ops.HANG_LABEL.stuck)).toBe(1)
    expect(last.failed).toEqual([])
    co.stop()
  })

  it('without the test hooks the message does nothing', () => {
    const co = coordinator()
    co.start()
    co.onMessage({ kind: 'test-stick', path: 'x' })
    expect(co.drives().map((d) => d.drive)).not.toContain('test-stuck')
    co.stop()
  })
})

describe('the io worker\'s jobs', () => {
  let dir = ''
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'frz-io-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })
  const fs = req('node:fs')
  const path = req('node:path')

  it('a stat of a name that is not there is an answer', () => {
    expect(IO.runJob({ op: 'stat', folder: dir, name: '.ccc-probe-1' }, fs, path, false)).toEqual({ ok: true })
    expect(IO.runJob({ op: 'stat', folder: join(dir, 'gone', 'deeper'), name: 'x' }, fs, path, false)).toEqual({ ok: true })
  })

  it('append: one line, rotated past its bound to .1 as app.log is', () => {
    const file = join(dir, 'logs', 'freezes.jsonl')
    expect(IO.runJob({ op: 'append', file, line: '{"a":1}', max: 30 }, fs, path, false)).toEqual({ ok: true })
    expect(readFileSync(file, 'utf8')).toBe('{"a":1}\n')
    IO.runJob({ op: 'append', file, line: '{"b":2,"pad":"xxxxxxxxxxxx"}', max: 30 }, fs, path, false)
    expect(readFileSync(`${file}.1`, 'utf8')).toBe('{"a":1}\n')
    expect(readFileSync(file, 'utf8')).toBe('{"b":2,"pad":"xxxxxxxxxxxx"}\n')
  })

  it('put: written beside, then renamed over; take: the last one read back, a bad or large one as null', () => {
    const file = join(dir, 'hang-heartbeat.json')
    expect(IO.runJob({ op: 'take', file }, fs, path, false)).toEqual({ ok: true, value: null })
    IO.runJob({ op: 'put', file, text: '{"v":1,"at":5}' }, fs, path, false)
    expect(existsSync(`${file}.new`)).toBe(false)
    expect(IO.runJob({ op: 'take', file }, fs, path, false)).toEqual({ ok: true, value: { v: 1, at: 5 } })
    IO.runJob({ op: 'put', file, text: '{"v":1,"at":6}' }, fs, path, false)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ v: 1, at: 6 })
    writeFileSync(file, 'not json')
    expect(IO.runJob({ op: 'take', file }, fs, path, false)).toEqual({ ok: true, value: null })
    writeFileSync(file, `{"v":1,"pad":"${'x'.repeat(70_000)}"}`)
    expect(statSync(file).size).toBeGreaterThan(64 * 1024)
    expect(IO.runJob({ op: 'take', file }, fs, path, false)).toEqual({ ok: true, value: null })
  })

  it('hold, with the test hooks, reads one byte and answers (a file that has one answers at once)', () => {
    const file = join(dir, 'one.txt')
    writeFileSync(file, 'x')
    expect(IO.runJob({ op: 'hold', path: file }, fs, path, true)).toEqual({ ok: true })
    expect(IO.runJob({ op: 'hold', path: join(dir, 'gone.txt') }, fs, path, true)).toEqual({ ok: true })
  })

  it('hold is refused without the test hooks; an unknown job is refused', () => {
    expect(IO.runJob({ op: 'hold', path: join(dir, 'x') }, fs, path, false)).toEqual({ ok: false, error: 'no test hooks' })
    expect(IO.runJob({ op: 'rm', file: dir }, fs, path, false)).toEqual({ ok: false, error: 'unknown job' })
  })
})
