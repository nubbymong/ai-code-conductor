// beta.34 freeze tracking, item 1 (the 01:27 stall of 10 Dec): the [jank]
// line names what ran DURING a stall, never the first message handled after
// it. Each IPC handler's synchronous part is timed (an invoke handler, and an
// ipcMain.on listener through ipcMain.emit), one over 250 ms is logged by its
// channel's name, and the line names the operations in flight (each covering
// at least half of the stall) and the slowest one that overlapped it. A long
// stall names the last IPC call begun BEFORE it, never one begun after it.
// The clock and the loop are faked: a handler "blocks" by moving the clock.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'

const logs = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { logs.push(m) }, logWarn: (m: string) => { logs.push(m) }, logError: (m: string) => { logs.push(m) },
}))

const ops = await import('../../../src/main/main-thread-ops')
const { startJankDetector, _stopJankDetectorForTest, onStall } = await import('../../../src/main/jank-detector')
const { trackIpcCalls } = await import('../../../src/main/ipc-call-tracking')

let now = 1_000
const jank = () => logs.filter((l) => l.startsWith('[jank]'))

/** A stand-in ipcMain: handle() keeps the wrapped listener; on/emit are an EventEmitter's. */
function fakeIpc() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const ipc = Object.assign(new EventEmitter(), {
    handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => { handlers.set(channel, listener) },
  })
  return { ipc, invoke: (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) }
}

beforeEach(() => {
  logs.length = 0
  now = 1_000
  ops._setMainThreadClockForTest(() => now)
  vi.useFakeTimers()
})
afterEach(() => {
  ops._resetMainThreadOpsForTest()
  _stopJankDetectorForTest()
  vi.useRealTimers()
})

describe('the stall names what ran during it, not the first message handled after it', () => {
  it('an invoke handler that held the thread 8.6 s is named; the 1 ms send handled after it is not', async () => {
    const { ipc, invoke } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.handle('session:save', () => { now += 8_600; return true })
    ipc.on('pty:write', () => { now += 1 })
    startJankDetector(() => now)
    now += 100
    expect(invoke('session:save', { sessions: [] })).toBe(true)
    // The owner's keystrokes, queued while the loop was held, handled first.
    ipc.emit('pty:write', {}, 'x')
    ops.noteIpcCall('pty:write')
    now += 99
    await vi.advanceTimersByTimeAsync(250)
    expect(jank()).toEqual(['[jank] main loop stalled 8800ms (expected ~250ms) near ipc session:save; no IPC call had begun before it'])
    expect(jank()[0]).not.toContain('pty:write')
  })

  it('a handler over 250 ms is logged by its channel name, and answers as before', () => {
    const { ipc, invoke } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.handle('config:load', (_e: unknown, a: unknown) => { now += 300; return { a } })
    ipc.handle('config:quick', () => { now += 250; return 1 })
    expect(invoke('config:load', 7)).toEqual({ a: 7 })
    expect(invoke('config:quick')).toBe(1)
    expect(logs).toEqual(['[ipc] config:load held the main thread 300 ms'])
  })

  it('an async handler is timed for its synchronous part only', async () => {
    const { ipc, invoke } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.handle('session:load', async () => { now += 40; await Promise.resolve(); now += 5_000; return 'done' })
    const p = invoke('session:load') as Promise<string>
    expect(await p).toBe('done')
    expect(logs).toEqual([])
  })

  it('an ipcMain.on listener that held the thread is named through ipcMain.emit, and emit answers as before', async () => {
    const { ipc } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.on('pty:spawn', () => { now += 3_000 })
    startJankDetector(() => now)
    expect(ipc.emit('pty:spawn', {}, { id: 'a' })).toBe(true)
    expect(ipc.emit('nobody:listens', {})).toBe(false)
    now += 250
    await vi.advanceTimersByTimeAsync(250)
    expect(jank()).toEqual(['[jank] main loop stalled 3250ms (expected ~250ms) near ipc pty:spawn'])
    expect(logs).toContain('[ipc] pty:spawn held the main thread 3000 ms')
  })

  it('a handler that throws still ends its operation, and the error goes on', () => {
    const { ipc, invoke } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.handle('x:boom', () => { now += 10; throw new Error('boom') })
    expect(() => invoke('x:boom')).toThrow('boom')
    now += 1
    expect(ops.stallReport(now - 1, now + 1).inFlight).toEqual([])
  })
})

describe('in flight, and the slowest that overlapped', () => {
  it('ops that each cover half the stall are in flight, most first, at most three', () => {
    const since = now
    const a = ops.noteMainThreadOp('ipc a:one')
    const b = ops.noteMainThreadOp('start of git.exe')
    now += 2_000
    b()
    now += 1_000
    a()
    const r = ops.stallReport(since, now)
    expect(r.inFlight.map((o) => o.label)).toEqual(['ipc a:one', 'start of git.exe'])
    expect(r.inFlight[0]).toMatchObject({ ms: 3_000, overlapMs: 3_000 })
    expect(r.slowest?.label).toBe('ipc a:one')
  })

  it('none in flight but one overlapped: the line says so, and names the slowest with its time', async () => {
    startJankDetector(() => now)
    now += 500
    const end = ops.noteMainThreadOp('ipc pty:resize')
    now += 40
    end()
    now += 2_460
    await vi.advanceTimersByTimeAsync(250)
    expect(jank()).toEqual(['[jank] main loop stalled 3000ms (expected ~250ms) near tick (no tracked app operation held it); the slowest overlapping: ipc pty:resize (40ms)'])
  })

  // Fix round (review MINOR 4): the messages queued during a stall are
  // handled once it ends, before the detector's tick, so they fall inside its
  // window. One that took 5 ms or more is kept, and was named as "the slowest
  // overlapping": the first message handled after the stall again. Only an
  // op that began in the stall's first half (or before it) can be named so.
  it('a 20 ms handler queued behind an 8 s stall is never named the slowest overlapping', async () => {
    const { ipc } = fakeIpc()
    trackIpcCalls(ipc as never)
    ipc.on('cli:check', () => { now += 20 })
    startJankDetector(() => now)
    // An untracked hold of 8 s, then the queued message, then the tick.
    now += 8_000
    ipc.emit('cli:check', {})
    now += 5
    const r = ops.stallReport(1_000, now)
    expect(r).toEqual({ inFlight: [], slowest: null })
    await vi.advanceTimersByTimeAsync(250)
    expect(jank()[0]).toContain('near tick (no tracked app operation in flight)')
    expect(jank()[0]).not.toContain('cli:check')
  })

  it('an op shorter than 5 ms is not kept, so it is never named', () => {
    const since = now
    const end = ops.noteMainThreadOp('ipc pty:write')
    now += 4
    end()
    expect(ops.stallReport(since, now + 1)).toEqual({ inFlight: [], slowest: null })
    expect(ops.mainThreadOpSince(since)).toBeNull()
  })

  it('an op that finished before the detector looked is kept with its start and end (noteFinishedOp)', () => {
    const since = now
    ops.noteFinishedOp('fs.readFileSync of big.json', now + 10, now + 2_510)
    now += 2_600
    expect(ops.stallReport(since, now).inFlight).toEqual([{ label: 'fs.readFileSync of big.json', ms: 2_500, overlapMs: 2_500 }])
  })

  it('a flood of short sends after a long op does not push the long one out', () => {
    const since = now
    const end = ops.noteMainThreadOp('ipc session:save')
    now += 6_000
    end()
    for (let i = 0; i < 500; i++) { const e = ops.noteMainThreadOp('ipc pty:write'); now += 1; e() }
    expect(ops.stallReport(since, now).inFlight.map((o) => o.label)).toEqual(['ipc session:save'])
  })
})

describe('a long stall names the last IPC call begun before it', () => {
  it('a call begun after the stall is never named as its; one begun before it is, with how long before', async () => {
    startJankDetector(() => now)
    // A call in a tick on time, then a stall of 5.6 s.
    now += 150
    ops.noteIpcCall('session:save')
    now += 100
    await vi.advanceTimersByTimeAsync(250)
    now += 5_600
    ops.noteIpcCall('pty:write')
    await vi.advanceTimersByTimeAsync(250)
    expect(jank()).toEqual(['[jank] main loop stalled 5600ms (expected ~250ms) near tick (no tracked app operation in flight); the last IPC call begun before it: session:save (100ms before it)'])
  })
})

describe('the detector hands each stall to its listeners', () => {
  it('one call per stall, with its window, length and report', async () => {
    const seen: unknown[] = []
    const off = onStall((s) => { seen.push(s) })
    startJankDetector(() => now)
    const end = ops.noteMainThreadOp('start of tool.exe')
    now += 2_400
    end()
    now += 100
    await vi.advanceTimersByTimeAsync(250)
    now += 250
    await vi.advanceTimersByTimeAsync(250)
    off()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ since: 1_000, until: 3_500, gapMs: 2_500, report: { inFlight: [{ label: 'start of tool.exe', ms: 2_400 }] } })
  })
})
