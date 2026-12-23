// beta.34 freeze tracking, item 4: one JSON line per freeze in freezes.jsonl
// beside app.log. A fake blocked loop (the jank detector on a fake clock,
// an operation that moves the clock 8.8 s while it runs) makes a stall; the
// record is collected after it and written off the main thread into a temp
// folder: the stall's length, what was in flight, the stack the watchdog
// caught (a stand-in), the window's state and long tasks, and PoolWatch's
// reading (a stand-in). Bounded, rotated as app.log is, read back at start
// for today's list (betas only), and no folder in it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, getLogDir: () => '' }))
const R = await import('../../../src/main/freeze-record')
const J = await import('../../../src/main/jank-detector')
const O = await import('../../../src/main/main-thread-ops')
const WW = await import('../../../src/main/window-watch')

const WALL0 = new Date(2026, 11, 10, 14, 0, 0).getTime()
let perf = 0
let wall = WALL0
let dir = ''

const pw = { detailed: true, lag: [{ time: '2026-12-10T14:00:05', timerMs: 1800, messageMs: 40, fileMs: 12, dwmMissed: 3 }], load: [{ time: '2026-12-10T14:00:05', cpu: 0.97, runQueue: 14 }], findings: [{ time: '2026-12-10T14:00:06', kind: 'PoolGrowth', severity: 'warn' }], pcLagged: true }

function deps(over: Partial<Parameters<typeof R.startFreezeRecord>[0]> = {}) {
  return {
    version: '2.1.3-beta.34',
    logDir: () => dir,
    takeStack: (from: number, to: number) => (WALL0 + 3_000 >= from && WALL0 + 3_000 <= to ? { capturedAt: WALL0 + 3_000, blockedMs: 2_050, frames: ['fsyncSync (fs:1500)', 'saveSessionState (index.js:4101)'] } : null),
    watchdogState: () => 'on' as const,
    windowState: () => ({ unresponsive: false, unresponsiveMs: 0 }),
    readLongTasks: async () => ({ count: 2, totalMs: 300, longestMs: 220 }),
    readPoolWatch: async () => pw,
    wallNow: () => wall,
    ...over,
  }
}

/** The fake blocked loop: the detector ticks, then an operation holds the
 *  loop `ms` (the clocks move while it runs), then the next tick sees it. */
async function stall(label: string, ms: number) {
  await vi.advanceTimersByTimeAsync(250)
  perf += 250; wall += 250
  const end = O.noteMainThreadOp(label)
  perf += ms; wall += ms
  end()
  await vi.advanceTimersByTimeAsync(250)
}

beforeEach(() => {
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), 'frz-rec-'))
  perf = 0
  wall = WALL0
  O._resetMainThreadOpsForTest()
  O._setMainThreadClockForTest(() => perf)
  J._stopJankDetectorForTest()
  WW._resetWindowWatchForTest(() => wall)
  R._resetFreezeRecordForTest()
})
afterEach(() => {
  J._stopJankDetectorForTest()
  R._resetFreezeRecordForTest()
  O._resetMainThreadOpsForTest()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

const lines = () => readFileSync(join(dir, R.FREEZES_FILE), 'utf8').trim().split('\n')

describe('one line per freeze', () => {
  it('an 8.8 s stall is written with its length, what held it, the stack, the window and PoolWatch', async () => {
    const heard: unknown[] = []
    await R.startFreezeRecord(deps({ onRecord: (e) => heard.push(e) }))
    J.startJankDetector(() => perf)
    await stall('ipc session:save', 8_800)
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    const got = lines()
    expect(got).toHaveLength(1)
    const rec = JSON.parse(got[0])
    expect(rec).toMatchObject({
      v: 1,
      kind: 'main',
      what: 'ipc session:save; no IPC call had begun before it',
      inFlight: [{ label: 'ipc session:save' }],
      stack: { blockedMs: 2_050, frames: ['fsyncSync (fs:1500)', 'saveSessionState (index.js:4101)'] },
      window: { unresponsive: false, unresponsiveMs: 0, longTasks: { count: 2, totalMs: 300, longestMs: 220 } },
      poolwatch: { pcLagged: true, findings: [{ kind: 'PoolGrowth', severity: 'warn' }] },
      app: '2.1.3-beta.34',
    })
    expect(rec.ms).toBeGreaterThanOrEqual(8_800)
    expect(got[0]).not.toContain(dir)
    expect(heard).toHaveLength(1)
    const today = R.freezesToday()
    expect(today).toHaveLength(1)
    // What the window is given of a freeze: when, how long, which kind, and the text Copy report copies. What was in
    // flight is a line of that text and is not sent a second time.
    expect(Object.keys(today[0]).sort()).toEqual(['at', 'kind', 'ms', 'report'])
    expect(today[0].kind).toBe('main')
    expect(today[0].report).toContain('In flight: ipc session:save; no IPC call had begun before it')
    expect(today[0].report).toMatch(/froze 9\.\d s from /)
    expect(today[0].report).toContain('Stack: fsyncSync (fs:1500) < saveSessionState (index.js:4101)')
    expect(today[0].report).toContain('PoolWatch: the PC itself was slow')
  })

  it('a stall under 2 s is not recorded', async () => {
    await R.startFreezeRecord(deps())
    J.startJankDetector(() => perf)
    await stall('ipc pty:write', 1_500)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
  })

  // Moved (STAT40): was "a stable build records it and keeps nothing to show"; it lists it now.
  it('a stable build records it, and no capture says why', async () => {
    await R.startFreezeRecord(deps({ takeStack: () => null, watchdogState: () => ({ off: 'a stable build' }) }))
    J.startJankDetector(() => perf)
    await stall('fs.readFileSync of state.json', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(JSON.parse(lines()[0]).stack).toBe('off (a stable build)')
  })

  // 2.1.3-beta.40 (STAT40): Services says Slow on every build, so a stable version lists
  // today's freezes too: the list is not told to by the app's version.
  it('a stable version lists freezesToday', async () => {
    await R.startFreezeRecord(deps({ version: '2.1.3', takeStack: () => null, watchdogState: () => ({ off: 'a stable build' }) }))
    J.startJankDetector(() => perf)
    await stall('fs.readFileSync of state.json', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    const listed = R.freezesToday()
    expect(listed).toHaveLength(1)
    expect(listed[0].ms).toBeGreaterThanOrEqual(2_000)
    expect(listed[0].kind).toBe('main')
  })

  // The beta.34 VM check (finding 3): a beta run under test said "a stable
  // build". The label carries the reason that applied.
  it.each([
    [{ off: 'a test run' }, 'off (a test run)'],
    [{ off: 'a stable build' }, 'off (a stable build)'],
    [{ off: 'the worker did not start' }, 'off (the worker did not start)'],
    ['off', 'off (not started)'],
    [{ unavailable: 'the inspector is busy' }, 'the watchdog cannot capture: the inspector is busy'],
    ['on', 'none captured'],
  ] as const)('no capture, the watchdog %j: the stack says %s', async (state, label) => {
    await R.startFreezeRecord(deps({ takeStack: () => null, watchdogState: () => state as never }))
    J.startJankDetector(() => perf)
    await stall('fs.readFileSync of state.json', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(JSON.parse(lines()[0]).stack).toBe(label)
  })

  it('the window not answering is a freeze of its own kind', async () => {
    await R.startFreezeRecord(deps())
    const win = new (await import('node:events')).EventEmitter()
    WW.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    wall += 6_000
    win.emit('responsive')
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(JSON.parse(lines()[0])).toMatchObject({ kind: 'window', ms: 6_000, window: { unresponsive: true, unresponsiveMs: 6_000 } })
  })

  it('PoolWatch not installed: the record says null', async () => {
    await R.startFreezeRecord(deps({ readPoolWatch: async () => null }))
    J.startJankDetector(() => perf)
    await stall('ipc session:save', 2_500)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(JSON.parse(lines()[0]).poolwatch).toBeNull()
  })
})

// Fix round (review MAJOR 3): on Windows the detector's clock runs on while
// the PC sleeps, so a wake looked like a freeze as long as the sleep (a
// "Froze 28800 s" toast on a beta). A stall or a window span within
// SLEEP_SLACK_MS of the PC's own suspend or resume is no freeze: no record,
// nothing listed, nothing to toast.
describe('a sleep of the PC is no freeze', () => {
  it('a stall that spans a suspend and resume makes no record and nothing to show; a real one after the wake still does', async () => {
    const heard: unknown[] = []
    await R.startFreezeRecord(deps({ onRecord: (e) => heard.push(e) }))
    J.startJankDetector(() => perf)
    await vi.advanceTimersByTimeAsync(250)
    perf += 250; wall += 250
    R.noteSystemSleep(wall)
    perf += 8 * 3_600_000; wall += 8 * 3_600_000
    R.noteSystemSleep(wall)
    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
    expect(heard).toEqual([])
    expect(R.freezesToday()).toEqual([])
    // A minute after the wake, a real stall is recorded as ever.
    perf += 60_000; wall += 60_000
    await stall('ipc session:save', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
    expect(heard).toHaveLength(1)
  })

  it('a window span across a sleep is no freeze either', async () => {
    await R.startFreezeRecord(deps())
    const win = new (await import('node:events')).EventEmitter()
    WW.watchWindowResponsiveness(win as never)
    win.emit('unresponsive')
    R.noteSystemSleep(wall + 1_000)
    wall += 3_600_000
    R.noteSystemSleep(wall)
    win.emit('responsive')
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
  })
})

// Fix round (review NIT 9): the quit stops the record. A freeze it was still
// collecting (the quit came within COLLECT_WAIT_MS of it: the update-and-quit
// stall class) is written then, without the window's long tasks and
// PoolWatch, which the quit does not wait for.
describe('a freeze still being collected at the quit', () => {
  it('is written at the stop, without the slower reads, and once only', async () => {
    const readLongTasks = vi.fn(async () => ({ count: 1, totalMs: 1, longestMs: 1 }))
    const readPoolWatch = vi.fn(async () => pw)
    await R.startFreezeRecord(deps({ readLongTasks, readPoolWatch }))
    J.startJankDetector(() => perf)
    await stall('start of tool.exe', 4_000)
    R.stopFreezeRecord()
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
    expect(JSON.parse(lines()[0])).toMatchObject({ kind: 'main', what: 'start of tool.exe', window: { longTasks: null }, poolwatch: null })
    expect(readLongTasks).not.toHaveBeenCalled()
    expect(readPoolWatch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS * 2)
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
  })
})

describe('the short form of a freeze for the week\'s causes', () => {
  const rec = (over: Partial<Parameters<typeof R.shortWhat>[0]>): Parameters<typeof R.shortWhat>[0] => ({
    v: 1, at: 'x', atMs: 1, kind: 'main', ms: 3_000, what: 'w', window: { unresponsive: false, unresponsiveMs: 0, longTasks: null }, poolwatch: null, app: 'a', ...over,
  })
  it('the operations in flight, else the slowest that overlapped with its time, else Not tracked; a window freeze reads Window', () => {
    expect(R.shortWhat(rec({ inFlight: [{ label: 'ipc a:one', ms: 3_000, overlapMs: 3_000 }, { label: 'start of git.exe', ms: 2_000, overlapMs: 2_000 }] }))).toBe('ipc a:one, start of git.exe')
    expect(R.shortWhat(rec({ inFlight: [], slowest: { label: 'ipc pty:resize', ms: 40, overlapMs: 40 } }))).toBe('ipc pty:resize 40ms')
    expect(R.shortWhat(rec({ inFlight: [], slowest: null }))).toBe('Not tracked')
    expect(R.shortWhat(rec({ kind: 'window' }))).toBe('Window')
  })
  it('a 9.96 s freeze reads 10 s in the report, as 10 s does', () => {
    expect(R.reportText(rec({ ms: 9_960 }))).toMatch(/froze 10 s from /)
    expect(R.reportText(rec({ ms: 9_940 }))).toMatch(/froze 9\.9 s from /)
  })
})

describe('bounded and rotated as app.log is', () => {
  it('a record past the bound is shrunk to fit', () => {
    const big: Parameters<typeof R.boundRecord>[0] = {
      v: 1, at: 'x', atMs: 1, kind: 'main', ms: 3_000, what: 'w'.repeat(5_000),
      inFlight: [{ label: 'l'.repeat(3_000), ms: 1, overlapMs: 1 }], slowest: null, lastIpc: null,
      stack: { frames: Array.from({ length: 24 }, (_, i) => `f${i} ${'z'.repeat(150)}`) },
      window: { unresponsive: false, unresponsiveMs: 0, longTasks: null },
      poolwatch: { ...pw, lag: Array(10).fill(pw.lag[0]), load: Array(10).fill(pw.load[0]), findings: Array(10).fill(pw.findings[0]) },
      app: '2.1.3-beta.34',
    }
    expect(JSON.stringify(big).length).toBeGreaterThan(R.MAX_RECORD_CHARS)
    const b = R.boundRecord(big)
    expect(JSON.stringify(b).length).toBeLessThanOrEqual(R.MAX_RECORD_CHARS)
    expect(b.ms).toBe(3_000)
    expect(R.FREEZES_MAX_BYTES).toBe(10 * 1024 * 1024)
  })

  it('past the size bound the file moves to .1 and a new one starts', async () => {
    writeFileSync(join(dir, R.FREEZES_FILE), `${'x'.repeat(2_000)}\n`)
    writeFileSync(join(dir, `${R.FREEZES_FILE}.1`), 'one\n')
    await R.startFreezeRecord(deps({ maxBytes: 2_100 }))
    J.startJankDetector(() => perf)
    await stall('ipc session:save', 2_500)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
    expect(readFileSync(join(dir, `${R.FREEZES_FILE}.1`), 'utf8')).toBe(`${'x'.repeat(2_000)}\n`)
    expect(readFileSync(join(dir, `${R.FREEZES_FILE}.2`), 'utf8')).toBe('one\n')
  })
})

// 2.1.3-beta.37 (crash recovery phase 1): the watchdog's worker writes its
// own lines to freezes.jsonl; while it runs, this record's lines go to it
// too (G4: one writer per file). A stall that was a wait on the user (an
// error box) is no freeze (G2). The worker's v 2 lines are skipped when
// read back (G5).
describe('one writer, the user\'s wait, and the worker\'s own lines', () => {
  it('G4: with the watchdog running, a line goes to its writer, and this record writes no file', async () => {
    const handed: Array<[string, string]> = []
    await R.startFreezeRecord(deps({ appendLine: (file, line) => { handed.push([file, line]); return true }}))
    J.startJankDetector(() => perf)
    await stall('ipc session:save', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(handed).toHaveLength(1)
    expect(handed[0][0]).toBe('freezes.jsonl')
    expect(JSON.parse(handed[0][1])).toMatchObject({ v: 1, kind: 'main' })
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
  })

  it('G4: with it off (its writer says no), this record writes the file as before', async () => {
    await R.startFreezeRecord(deps({ appendLine: () => false }))
    J.startJankDetector(() => perf)
    await stall('ipc session:save', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
  })

  it('G2: a stall that spanned an error box waiting on the user is not recorded, nothing to show', async () => {
    const heard: unknown[] = []
    await R.startFreezeRecord(deps({ onRecord: (e) => heard.push(e) }))
    J.startJankDetector(() => perf)
    await vi.advanceTimersByTimeAsync(250)
    perf += 250; wall += 250
    O.setUserWaitFlag(true, wall + 100)
    perf += 6_000; wall += 6_000
    O.setUserWaitFlag(false, wall)
    await vi.advanceTimersByTimeAsync(250)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(existsSync(join(dir, R.FREEZES_FILE))).toBe(false)
    expect(heard).toEqual([])
    // A real stall a minute later is recorded as ever.
    perf += 60_000; wall += 60_000
    await stall('ipc session:save', 3_000)
    await vi.advanceTimersByTimeAsync(R.COLLECT_WAIT_MS)
    await R._freezeRecordIdleForTest()
    expect(lines()).toHaveLength(1)
  })

  it('G5: a v 2 line (the worker\'s hang, drive or gap line) is not a record', () => {
    const hang = JSON.stringify({ v: 2, kind: 'hang', at: 'x', atMs: 1, n: 1, ms: 2_000, call: 'fsyncSync', file: 'a.json', drive: 'F:', ops: [], drives: [], stack: 'off (a stable build)', saidAtMs: 2, app: '2.1.3', pid: 1 })
    expect(R.readRecordLine(hang)).toBeNull()
    expect(R.readRecordLine(JSON.stringify({ v: 2, kind: 'main', at: 'x', atMs: 1, ms: 3_000, what: 'w', window: {} }))).toBeNull()
  })
})

describe('a freeze that ends just before midnight (Slow holds 10 minutes past it)', () => {
  const MIDNIGHT = new Date(2026, 11, 11, 0, 0, 0).getTime()
  const mk = (atMs: number, ms: number) => JSON.stringify({ v: 1, at: new Date(atMs).toISOString(), atMs, kind: 'main', ms, what: 'ipc x', window: { unresponsive: false, unresponsiveMs: 0, longTasks: null }, poolwatch: null, app: '2.1.3' })

  it('the carry is the one Slow holds a freeze for', async () => {
    const { SLOW_WINDOW_MS } = await import('../../../src/renderer/lib/services-slow')
    expect(R.FREEZE_CARRY_MS).toBe(SLOW_WINDOW_MS)
  })

  it('stays listed for FREEZE_CARRY_MS after it ended, then goes; the day before it began does not drop it early', async () => {
    // A 25 s freeze that began at 23:58:00 on the 10th, and one of 40 s at 23:40.
    writeFileSync(join(dir, R.FREEZES_FILE), [mk(MIDNIGHT - 120_000, 25_000), mk(MIDNIGHT - 1_200_000, 40_000), ''].join('\n'))
    wall = MIDNIGHT + 3 * 60_000
    await R.startFreezeRecord(deps())
    // 00:03: the first ended at 23:58:25, 4.6 minutes ago; the second ended at 23:40:40, 22 minutes ago.
    expect(R.freezesToday(wall).map((e) => e.ms)).toEqual([25_000])
    // 00:08:24 is still inside the 10 minutes; 00:08:25 is not.
    const end = MIDNIGHT - 120_000 + 25_000
    expect(R.freezesToday(end + R.FREEZE_CARRY_MS - 1).map((e) => e.ms)).toEqual([25_000])
    expect(R.freezesToday(end + R.FREEZE_CARRY_MS)).toEqual([])
  })

  it('a freeze of yesterday that ended long before midnight is not listed', async () => {
    writeFileSync(join(dir, R.FREEZES_FILE), [mk(MIDNIGHT - 7_200_000, 25_000), ''].join('\n'))
    wall = MIDNIGHT + 60_000
    await R.startFreezeRecord(deps())
    expect(R.freezesToday(wall)).toEqual([])
  })
})

describe('today\'s freezes, read back at start', () => {
  it('only today\'s, from the file\'s tail, and a bad line is skipped', async () => {
    const mk = (atMs: number, ms: number) => JSON.stringify({ v: 1, at: new Date(atMs).toISOString(), atMs, kind: 'main', ms, what: 'ipc x', window: { unresponsive: false, unresponsiveMs: 0, longTasks: null }, poolwatch: null, app: '2.1.3-beta.34' })
    writeFileSync(join(dir, R.FREEZES_FILE), [mk(WALL0 - 86_400_000, 4_000), 'not json', mk(WALL0 - 3_600_000, 6_000), ''].join('\n'))
    await R.startFreezeRecord(deps())
    const today = R.freezesToday()
    expect(today.map((e) => e.ms)).toEqual([6_000])
    expect(today[0].report).toContain('froze 6.0 s')
  })
})
