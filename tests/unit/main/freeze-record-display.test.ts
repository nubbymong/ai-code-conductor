// The freeze record's line for a change of screen (issue #848; lane MEM43, pull
// request 3): from the change's start to 10 s after it settles, main's stalls
// of 500 ms or more and the window's long tasks go into ONE line, kind
// 'display', that no reader of freezes counts. A fake blocked loop (the jank
// detector on a fake clock), as freeze-record.test.ts drives it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, getLogDir: () => '' }))
const R = await import('../../../src/main/freeze-record')
const J = await import('../../../src/main/jank-detector')
const O = await import('../../../src/main/main-thread-ops')
const WW = await import('../../../src/main/window-watch')

const WALL0 = new Date(2026, 11, 23, 9, 0, 0).getTime()
let perf = 0
let wall = WALL0
let dir = ''
let longTasks: { count: number; totalMs: number; longestMs: number } | null = null

const deps = () => ({
  version: '2.1.3-beta.43',
  logDir: () => dir,
  takeStack: () => null,
  watchdogState: () => 'off' as const,
  windowState: () => ({ unresponsive: false, unresponsiveMs: 0 }),
  readLongTasks: async () => longTasks,
  readPoolWatch: async () => null,
  wallNow: () => wall,
})

/** The clocks move `ms`, the detector ticking every 250 ms. */
async function pass(ms: number) {
  for (let t = 0; t < ms; t += 250) { perf += 250; wall += 250; await vi.advanceTimersByTimeAsync(250) }
}
/** An operation holds the loop `ms`, then the next tick sees it. */
async function stall(label: string, ms: number) {
  await pass(250)
  const end = O.noteMainThreadOp(label)
  perf += ms; wall += ms
  end()
  // The next tick sees the gap, which is the operation's own length.
  await vi.advanceTimersByTimeAsync(250)
}

const lines = () => (existsSync(join(dir, R.FREEZES_FILE)) ? readFileSync(join(dir, R.FREEZES_FILE), 'utf8').trim().split('\n') : [])
const written = async () => { await pass(R.COLLECT_WAIT_MS + 250); await R._freezeRecordIdleForTest(); return lines().map((l) => JSON.parse(l)) }

beforeEach(async () => {
  vi.useFakeTimers()
  dir = mkdtempSync(join(tmpdir(), 'frz-display-'))
  perf = 0
  wall = WALL0
  longTasks = { count: 3, totalMs: 1_900, longestMs: 1_200 }
  O._resetMainThreadOpsForTest()
  O._setMainThreadClockForTest(() => perf)
  J._stopJankDetectorForTest()
  WW._resetWindowWatchForTest(() => wall)
  R._resetFreezeRecordForTest()
  await R.startFreezeRecord(deps())
  J.startJankDetector(() => perf)
})
afterEach(() => {
  J._stopJankDetectorForTest()
  R._resetFreezeRecordForTest()
  O._resetMainThreadOpsForTest()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('one line per change of screen', () => {
  it('holds the stalls of 500 ms or more from its start to 10 s after it settles, the long tasks and the wait for the display', async () => {
    R.noteDisplayChange('started')
    R.noteDisplayAfterInput(3_200)
    await stall('ipc pty:resize', 700)
    await stall('ipc session:save', 150)
    R.noteDisplayChange('settled')
    await stall('tick work after the change', 900)
    await pass(R.DISPLAY_TAIL_MS)
    await stall('a stall past the change', 900)
    const got = await written()
    const display = got.filter((r) => r.kind === 'display')
    expect(display).toHaveLength(1)
    expect(display[0]).toMatchObject({
      v: 2,
      inputToDisplayMs: 3_200,
      moreStalls: 0,
      longTasks: { count: 3, totalMs: 1_900, longestMs: 1_200 },
      app: '2.1.3-beta.43',
    })
    expect(display[0].stalls.map((s: { ms: number }) => s.ms)).toEqual([700, 900])
    expect(display[0].stalls[0].what).toContain('ipc pty:resize')
    // Not one of them is a freeze: nothing else was written, and today's list is empty.
    expect(got).toHaveLength(1)
    expect(R.freezesToday()).toEqual([])
    expect(R.readRecordLine(lines()[0])).toBeNull()
  })

  it('a change that comes while the last one is still listened to joins its line: a change writes one line at most', async () => {
    for (let i = 0; i < 4; i++) {
      R.noteDisplayChange('started')
      await pass(1_500)
      R.noteDisplayChange('settled')
      await pass(R.DISPLAY_TAIL_MS - 2_000)
    }
    await pass(R.DISPLAY_TAIL_MS)
    expect((await written()).filter((r) => r.kind === 'display')).toHaveLength(1)
  })

  it('a long task under 500 ms is not kept, and a stall of 2 s or more is also a freeze of its own', async () => {
    longTasks = { count: 2, totalMs: 300, longestMs: 220 }
    R.noteDisplayChange('started')
    await stall('ipc pty:resize', 2_500)
    R.noteDisplayChange('settled')
    await pass(R.DISPLAY_TAIL_MS)
    const got = await written()
    expect(got.map((r) => r.kind).sort()).toEqual(['display', 'main'])
    expect(got.find((r) => r.kind === 'display')!.longTasks).toBeNull()
  })

  it('names ten stalls at most, counts the rest, and is bounded as a record is', async () => {
    R.noteDisplayChange('started')
    for (let i = 0; i < 14; i++) await stall(`x${'y'.repeat(300)} ${i}`, 600)
    R.noteDisplayChange('settled')
    await pass(R.DISPLAY_TAIL_MS)
    const [line] = (await written()).filter((r) => r.kind === 'display')
    expect(line.stalls).toHaveLength(10)
    expect(line.moreStalls).toBe(4)
    expect(lines().every((l) => l.length <= R.MAX_RECORD_CHARS)).toBe(true)
  })

  it('a change that goes on and on is closed at its bound', async () => {
    R.noteDisplayChange('started')
    await pass(R.DISPLAY_MARK_MAX_MS)
    expect((await written()).filter((r) => r.kind === 'display')).toHaveLength(1)
  })

  it('a change still open at the quit is written then, without the long tasks', async () => {
    R.noteDisplayChange('started')
    R.stopFreezeRecord()
    await R._freezeRecordIdleForTest()
    const [line] = lines().map((l) => JSON.parse(l))
    expect(line).toMatchObject({ kind: 'display', longTasks: null, stalls: [] })
  })
})
