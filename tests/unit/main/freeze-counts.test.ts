// 2.1.3-beta.37 (crash recovery phase 1, part 5): hourly sync-call counts
// per file and drive (freeze-counts.jsonl), on betas, to set phase 4's order.
// The fs wrapper over a stand-in module object (nothing read or written) on
// a fake clock; the counts module; and the watchdog handing the hour's line
// to its writer. G6: one row per (call, file, drive) with count, total and
// longest; the cap; the fold of hex and digit runs; take() empties; nothing
// counted on a stable build.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

const ops = await import('../../../src/main/main-thread-ops')
const T = await import('../../../src/main/main-thread-timing')
const C = await import('../../../src/main/sync-call-counts')
const D = await import('../../../src/main/freeze-watchdog')

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
let now = 1_000
beforeEach(() => {
  now = 1_000
  ops._setMainThreadClockForTest(() => now)
  C._resetSyncCountsForTest()
})
afterEach(() => {
  D._stopFreezeWatchdogForTest()
  ops._resetMainThreadOpsForTest()
  T._resetMainThreadTimingForTest()
  C._resetSyncCountsForTest()
})

describe('G6: the counts', () => {
  it('one row per call, file and drive: count, total and longest, from the wrapper\'s own clock reads', () => {
    C.setSyncCountsOn(true, 0)
    const fs = {
      readFileSync: (p: string) => { now += p.endsWith('big.json') ? 40 : 2; return '' },
      statSync: (_p: string) => { now += 1; return {} },
    }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    fs.readFileSync('F:\\a\\big.json')
    fs.readFileSync('F:\\a\\big.json')
    fs.readFileSync('C:\\b\\small.json')
    fs.statSync('F:\\a\\big.json')
    const { rows } = C.takeSyncCounts(3_600_000)
    expect(rows).toEqual([
      ['readFileSync', 'big.json', 'F:', 2, 80, 40],
      ['readFileSync', 'small.json', 'C:', 1, 2, 2],
      ['statSync', 'big.json', 'F:', 1, 1, 1],
    ])
  })

  it('take() empties; a call a call makes is not counted again', () => {
    C.setSyncCountsOn(true)
    const fs: Record<string, (...a: unknown[]) => unknown> = {}
    fs.openSync = () => 3
    fs.closeSync = () => undefined
    fs.readFileSync = (p: unknown) => { now += 5; fs.closeSync(fs.openSync(p)); return '' }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    fs.readFileSync('F:\\x.json')
    expect(C.takeSyncCounts().rows.map((r) => r[0])).toEqual(['readFileSync'])
    expect(C.takeSyncCounts().rows).toEqual([])
  })

  it('names that differ only by a run of six or more hex digits or digits are one row; the heaviest 200, then one other row', () => {
    C.setSyncCountsOn(true)
    C.noteSyncCall('writeFileSync', 'settings.json.3f2a9c1b.tmp', 'F:', 3)
    C.noteSyncCall('writeFileSync', 'settings.json.77aa00ff.tmp', 'F:', 4)
    C.noteSyncCall('writeFileSync', 'log-20261212.txt', 'F:', 1)
    C.noteSyncCall('writeFileSync', 'log-20261213.txt', 'F:', 1)
    C.noteSyncCall('readFileSync', 'a1.json', 'F:', 1)
    expect(C.takeSyncCounts().rows).toEqual([
      ['writeFileSync', 'settings.json.#.tmp', 'F:', 2, 7, 4],
      ['writeFileSync', 'log-#.txt', 'F:', 2, 2, 1],
      ['readFileSync', 'a1.json', 'F:', 1, 1, 1],
    ])
    for (let i = 0; i < 250; i++) C.noteSyncCall('statSync', `f${'x'.repeat(i % 5)}${String.fromCharCode(65 + (i % 26))}${i}.json`, 'C:', 300 - i)
    const { rows } = C.takeSyncCounts()
    expect(rows).toHaveLength(C.TOP_ROWS + 1)
    expect(rows[0][4]).toBe(300)
    expect(rows[C.TOP_ROWS][0]).toBe('other')
    expect(rows[C.TOP_ROWS][3]).toBe(50)
  })

  it('at most 4,000 keys: past that a call is counted under its call, other and its drive', () => {
    C.setSyncCountsOn(true)
    for (let i = 0; i < C.MAX_KEYS + 10; i++) C.noteSyncCall('statSync', `n${String.fromCharCode(97 + (i % 26))}${i.toString(36)}z`, 'C:', 1)
    const { rows } = C.takeSyncCounts()
    const other = rows.find((r) => r[1] === 'other' && r[0] === 'statSync')
    expect(other?.[3]).toBe(10)
  })

  it('a line is whole: 200 rows of long names shrink to fit MAX_LINE_CHARS, the lightest summed into the other row', () => {
    C.setSyncCountsOn(true, 0)
    // 200 distinct 72-character names with no hex or digit run to fold: the full 200 rows run past 16 KB.
    const name = (i: number) => `${'s'.repeat(70)}${String.fromCharCode(103 + (i % 20))}${String.fromCharCode(103 + Math.floor(i / 20))}`
    for (let i = 0; i < 200; i++) C.noteSyncCall('readFileSync', name(i), 'F:', 300 - i)
    const probe = JSON.stringify(Array.from({ length: 200 }, (_, i) => ['readFileSync', name(i), 'F:', 1, 300 - i, 300 - i]))
    expect(probe.length).toBeGreaterThan(C.MAX_LINE_CHARS)
    const text = C.takeSyncCountsLine('2.1.3-beta.37', 3_600_000)!
    expect(text.length).toBeLessThanOrEqual(C.MAX_LINE_CHARS)
    const line = JSON.parse(text) as { v: number; hourMs: number; rows: Array<[string, string, string, number, number, number]> }
    expect(line.v).toBe(1)
    // The heaviest are kept, in order; the rest are one 'other' row; no call is lost.
    expect(line.rows[0][1]).toBe(name(0))
    expect(line.rows[0][4]).toBe(300)
    const other = line.rows[line.rows.length - 1]
    expect(other.slice(0, 3)).toEqual(['other', 'other', 'other'])
    expect(line.rows.reduce((n, r) => n + r[3], 0)).toBe(200)
    expect(line.rows.length).toBeLessThan(200)
    // Whole again at the cap: the same names, fewer of them, fit as they are.
    C.setSyncCountsOn(true, 0)
    for (let i = 0; i < 20; i++) C.noteSyncCall('readFileSync', name(i), 'F:', 300 - i)
    const small = JSON.parse(C.takeSyncCountsLine('2.1.3-beta.37', 3_600_000)!)
    expect(small.rows).toHaveLength(20)
    expect(small.rows.some((r: string[]) => r[0] === 'other')).toBe(false)
  })

  it('the counts line and the worker take the same bound', () => {
    const W = createRequire(join(SRC, 'x.js'))('./freeze-watchdog-worker.cjs') as { MAX_APPEND_CHARS: number }
    expect(C.MAX_LINE_CHARS).toBe(W.MAX_APPEND_CHARS)
  })

  it('the cap is per hour: after a take, a new file is a row of its own again', () => {
    C.setSyncCountsOn(true)
    for (let i = 0; i < C.MAX_KEYS + 10; i++) C.noteSyncCall('statSync', `n${String.fromCharCode(97 + (i % 26))}${i.toString(36)}z`, 'C:', 1)
    C.takeSyncCounts()
    C.noteSyncCall('statSync', 'fresh.json', 'C:', 1)
    expect(C.takeSyncCounts().rows).toEqual([['statSync', 'fresh.json', 'C:', 1, 1, 1]])
  })

  it('a stable build counts nothing', () => {
    const fs = { readFileSync: (_p: string) => { now += 3; return '' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    fs.readFileSync('F:\\x.json')
    expect(C.takeSyncCountsLine('2.1.3')).toBeNull()
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    D.startFreezeWatchdog({ version: '2.1.3', env: {}, logDir: 'L', makeWorker: () => w })
    expect(C.syncCountsOn()).toBe(false)
    fs.readFileSync('F:\\x.json')
    D.flushSyncCounts()
    expect(w.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ file: 'freeze-counts.jsonl' }))
  })

  it('a beta: the hour\'s line goes to the watchdog\'s writer, freeze-counts.jsonl', () => {
    const fs = { readFileSync: (_p: string) => { now += 3; return '' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    D.startFreezeWatchdog({ version: '2.1.3-beta.37', env: {}, logDir: 'L', makeWorker: () => w })
    fs.readFileSync('F:\\a\\settings.json')
    D.flushSyncCounts()
    const call = w.postMessage.mock.calls.map((c) => c[0]).find((m) => m?.file === 'freeze-counts.jsonl')
    const line = JSON.parse(call.line)
    expect(line).toMatchObject({ v: 1, app: '2.1.3-beta.37', rows: [['readFileSync', 'settings.json', 'F:', 1, 3, 3]] })
    expect(typeof line.hourMs).toBe('number')
  })
})
