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

// 2.1.3-beta.40 (FRZ40 PR 4): the hour's line also says which programs the main
// thread started and how long it was held, how much CPU and memory each of the
// app's processes used, and how many minutes the window was hidden, unfocused
// and focused. A reading of the next week's figures (a background process over
// 5 % of a core, or a window left hidden) needs them: nothing else holds them.
describe('FRZ40 PR 4: program starts, the app\'s processes and the window\'s minutes', () => {
  const H = () => import('../../../src/main/hourly-processes')

  it('a program start on the main thread is a row: program, count, total, longest', () => {
    C.setSyncCountsOn(true, 0)
    ops.timedStart('C:\\Program Files\\Git\\cmd\\git.exe', () => { now += 4 })
    ops.timedStart('C:\\Program Files\\Git\\cmd\\git.exe', () => { now += 10 })
    ops.timedStart('attrib.exe', () => { now += 30 }, 'run')
    const line = JSON.parse(C.takeSyncCountsLine('2.1.3-beta.40', 3_600_000)!)
    expect(line.starts).toEqual([['attrib.exe', 1, 30, 30], ['git.exe', 2, 14, 10]])
    // The base name only: never the folder it was in.
    expect(JSON.stringify(line)).not.toContain('Program Files')
  })

  it('the child_process wrappers count their starts too, once, the outer one of a nested pair', () => {
    C.setSyncCountsOn(true, 0)
    const cp = { spawn: (_p: string) => { now += 2; return {} }, spawnSync: (_p: string) => { now += 5; return {} } }
    T.installMainThreadTiming({ childProcess: cp, platform: 'win32' })
    cp.spawn('C:\\x\\a.exe')
    cp.spawnSync('C:\\x\\b.exe')
    ops.timedStart('outer.exe', () => { cp.spawn('C:\\x\\inner.exe') })
    const line = JSON.parse(C.takeSyncCountsLine('2.1.3-beta.40', 3_600_000)!)
    const names = line.starts.map((r: unknown[]) => r[0])
    expect(names.sort()).toEqual(['a.exe', 'b.exe', 'outer.exe'])
    expect(line.starts.find((r: unknown[]) => r[0] === 'outer.exe')[1]).toBe(1)
  })

  it('a line with starts and no file call is still written; one with nothing is not', () => {
    C.setSyncCountsOn(true, 0)
    expect(C.takeSyncCountsLine('2.1.3-beta.40')).toBeNull()
    ops.timedStart('git.exe', () => { now += 1 })
    const line = JSON.parse(C.takeSyncCountsLine('2.1.3-beta.40')!)
    expect(line.rows).toEqual([])
    expect(line.starts).toEqual([['git.exe', 1, 1, 1]])
  })

  it('take() empties the starts; a stable build counts none', () => {
    C.setSyncCountsOn(true, 0)
    ops.timedStart('git.exe', () => { now += 1 })
    C.takeSyncCountsLine('2.1.3-beta.40')
    expect(C.takeSyncCountsLine('2.1.3-beta.40')).toBeNull()
    C.setSyncCountsOn(false)
    ops.timedStart('git.exe', () => { now += 1 })
    expect(C.takeSyncCountsLine('2.1.3')).toBeNull()
  })

  it('the app\'s processes: type or service name, CPU seconds in the hour, working set in MB', async () => {
    const { createProcessKeeper } = await H()
    let t = 1_000_000
    const keeper = createProcessKeeper(() => t)
    const m = (pid: number, type: string, cpu: number, kb: number, extra: Record<string, unknown> = {}) => ({ pid, type, cpu: { cumulativeCPUUsage: cpu }, memory: { workingSetSize: kb }, ...extra })
    // First read: what each has used since it began (nothing before it to subtract).
    const first = keeper.take([m(1, 'Browser', 40, 300_000), m(2, 'Tab', 900, 500_000), m(3, 'GPU', 300, 150_000), m(4, 'Utility', 50, 90_000, { name: 'ccc-tokenomics', serviceName: 'node.mojom.NodeService' })])
    expect(first.rows).toEqual([['Tab', 900, 488], ['GPU', 300, 146], ['Utility ccc-tokenomics', 50, 88], ['Browser', 40, 293]])
    t += 3_600_000
    // The next read: the hour's own seconds, by process; one process gone, one new.
    const second = keeper.take([m(1, 'Browser', 52.5, 310_000), m(2, 'Tab', 1_260, 520_000), m(5, 'Utility', 4, 40_000, { name: 'Network Service', serviceName: 'network.mojom.NetworkService' })])
    expect(second.fromMs).toBe(1_000_000)
    expect(second.rows).toEqual([['Tab', 360, 508], ['Browser', 12.5, 303], ['Utility Network Service', 4, 39]])
  })

  it('the app\'s three workers are three rows, from the shapes app.getAppMetrics gave on the VM', async () => {
    const { createProcessKeeper, workerNamesByPid } = await H()
    // The entries as Electron gave them (scripts/perf's own test holds the same shapes): the service
    // name of a forked worker is in `name`; `serviceName` is the interface every Node worker shares.
    const real = [
      { pid: 120, type: 'Utility', name: 'ccc-tokenomics', serviceName: 'node.mojom.NodeService', cpu: { cumulativeCPUUsage: 335 }, memory: { workingSetSize: 200_000 } },
      { pid: 121, type: 'Utility', name: null, serviceName: 'node.mojom.NodeService', cpu: { cumulativeCPUUsage: 10 }, memory: { workingSetSize: 60_000 } },
      { pid: 129, type: 'Utility', name: 'Node Utility Process', serviceName: 'node.mojom.NodeService', cpu: { cumulativeCPUUsage: 6 }, memory: { workingSetSize: 50_000 } },
      { pid: 112, type: 'Utility', name: 'Network Service', serviceName: 'network.mojom.NetworkService', cpu: { cumulativeCPUUsage: 3 }, memory: { workingSetSize: 40_000 } },
    ]
    // Without a word from the Services rows the workers Electron named stay apart, and the two it did not name
    // are one 'Utility' row, never a row called after the interface they share.
    const alone = createProcessKeeper(() => 1).take(real as never)
    expect(alone.rows.map((r) => r[0])).toEqual(['Utility ccc-tokenomics', 'Utility', 'Utility Network Service'])
    expect(alone.rows[1]).toEqual(['Utility', 16, 107])
    expect(JSON.stringify(alone.rows)).not.toContain('mojom')
    // With the Services rows' pids the three workers are three rows, each by the name it was forked with.
    const known = workerNamesByPid([{ id: 'tokenomics', pid: 120 }, { id: 'logging', pid: 121 }, { id: 'hooks', pid: 129 }, { id: 'mcp', pid: 5 }, { id: 'watchdog', pid: null }, { id: 'logging', pid: 0 }])
    expect([...known.entries()].sort((a, b) => a[0] - b[0])).toEqual([[120, 'ccc-tokenomics'], [121, 'ccc-transcripts'], [129, 'ccc-hooks-gateway']])
    const rows = createProcessKeeper(() => 1).take(real as never, known).rows
    expect(rows.map((r) => r[0])).toEqual(['Utility ccc-tokenomics', 'Utility ccc-transcripts', 'Utility ccc-hooks-gateway', 'Utility Network Service'])
    expect(rows.map((r) => r[1])).toEqual([335, 10, 6, 3])
  })

  it('processes are named by kind or service only: no path, no id, no title', async () => {
    const { createProcessKeeper } = await H()
    const keeper = createProcessKeeper(() => 1)
    const out = keeper.take([
      { pid: 9, type: 'Utility', serviceName: 'C:\\Users\\Ann\\SECRET\\worker.exe --token=abc123456789', cpu: { cumulativeCPUUsage: 5 }, memory: { workingSetSize: 1_024 } },
      { pid: 10, type: 'Tab', name: 'Ann\'s private session 0123456789abcdef', cpu: { cumulativeCPUUsage: 5 }, memory: { workingSetSize: 1_024 } },
      // A page's title is plain words and must still never be read: only a utility process is named.
      { pid: 11, type: 'Tab', name: 'Quarterly pricing plan', cpu: { cumulativeCPUUsage: 7 }, memory: { workingSetSize: 1_024 } },
      { pid: 12, type: 'GPU', serviceName: 'Graphics words', cpu: { cumulativeCPUUsage: 3 }, memory: { workingSetSize: 1_024 } },
    ] as never)
    const text = JSON.stringify(out)
    for (const bad of ['SECRET', 'Ann', 'token', '0123456789', 'C:\\', 'Users', 'Quarterly', 'pricing', 'Graphics']) expect(text).not.toContain(bad)
    expect(out.rows.every((r) => /^[A-Za-z0-9 ._#-]{1,40}$/.test(r[0]))).toBe(true)
  })

  it('a reading that cannot be used is left out, never made up', async () => {
    const { createProcessKeeper } = await H()
    const keeper = createProcessKeeper(() => 1)
    const out = keeper.take([
      { pid: 1, type: 'Tab', cpu: {}, memory: { workingSetSize: 2_048 } },
      { pid: 2, type: 'GPU', cpu: { cumulativeCPUUsage: -4 }, memory: { workingSetSize: Number.NaN } },
      null,
      { type: 'Browser' },
    ] as never)
    expect(out.rows).toEqual([['Tab', 0, 2], ['GPU', 0, 0]])
    expect(keeper.take(undefined as never).rows).toEqual([])
  })

  it('the window\'s minutes: hidden, unfocused and focused, taken and started again', async () => {
    const { createWindowTimeKeeper } = await H()
    let t = 0
    const w = createWindowTimeKeeper(() => t, 'focused')
    t += 20 * 60_000; w.set('unfocused')
    t += 30 * 60_000; w.set('hidden')
    t += 10 * 60_000
    expect(w.take()).toEqual({ hiddenMin: 10, unfocusedMin: 30, focusedMin: 20 })
    // Taken: the next hour starts from the state it is in now (hidden).
    t += 60 * 60_000
    expect(w.take()).toEqual({ hiddenMin: 60, unfocusedMin: 0, focusedMin: 0 })
    // The same state set again changes nothing; a state it does not know is not taken.
    w.set('hidden'); w.set('nonsense' as never)
    t += 5 * 60_000
    expect(w.take()).toEqual({ hiddenMin: 5, unfocusedMin: 0, focusedMin: 0 })
  })

  it('the window\'s state is read from its own three answers', async () => {
    const { windowStateOf } = await H()
    expect(windowStateOf({ isVisible: () => true, isMinimized: () => false, isFocused: () => true })).toBe('focused')
    expect(windowStateOf({ isVisible: () => true, isMinimized: () => false, isFocused: () => false })).toBe('unfocused')
    expect(windowStateOf({ isVisible: () => false, isMinimized: () => false, isFocused: () => false })).toBe('hidden')
    expect(windowStateOf({ isVisible: () => true, isMinimized: () => true, isFocused: () => false })).toBe('hidden')
    expect(windowStateOf({ isVisible: () => { throw new Error('gone') }, isMinimized: () => false, isFocused: () => false })).toBe('hidden')
  })

  it('on the hour the line carries the extras; a flush after a stall does not ask for them', () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    const fs = { readFileSync: (_p: string) => { now += 3; return '' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    D.startFreezeWatchdog({ version: '2.1.3-beta.40', env: {}, logDir: 'L', makeWorker: () => w })
    const extras = vi.fn(() => ({ procs: { fromMs: 5, rows: [['Tab', 12, 400] as [string, number, number]] }, window: { hiddenMin: 1, unfocusedMin: 2, focusedMin: 57 } }))
    D.setHourlyExtras(extras)
    fs.readFileSync('F:\\a\\settings.json')
    D.flushSyncCounts()
    expect(extras).not.toHaveBeenCalled()
    fs.readFileSync('F:\\a\\settings.json')
    D.flushSyncCounts(true)
    expect(extras).toHaveBeenCalledTimes(1)
    const lines = w.postMessage.mock.calls.map((c) => c[0]).filter((m) => m?.file === 'freeze-counts.jsonl').map((m) => JSON.parse(m.line))
    expect(lines).toHaveLength(2)
    expect('procs' in lines[0]).toBe(false)
    expect(lines[1].procs).toEqual({ fromMs: 5, rows: [['Tab', 12, 400]] })
    expect(lines[1].window).toEqual({ hiddenMin: 1, unfocusedMin: 2, focusedMin: 57 })
  })

  it('an extras source that throws never stops the line', () => {
    const w = Object.assign(new EventEmitter(), { unref: vi.fn(), terminate: vi.fn(async () => 0), postMessage: vi.fn() })
    const fs = { readFileSync: (_p: string) => { now += 3; return '' } }
    T.installMainThreadTiming({ fs, platform: 'win32' })
    D.startFreezeWatchdog({ version: '2.1.3-beta.40', env: {}, logDir: 'L', makeWorker: () => w })
    D.setHourlyExtras(() => { throw new Error('metrics gone') })
    fs.readFileSync('F:\\a\\settings.json')
    expect(() => D.flushSyncCounts(true)).not.toThrow()
    const call = w.postMessage.mock.calls.map((c) => c[0]).find((m) => m?.file === 'freeze-counts.jsonl')
    expect(JSON.parse(call.line).rows).toHaveLength(1)
  })

  it('a line is never over its bound, whatever the groups hold', () => {
    C.setSyncCountsOn(true, 0)
    const long = (i: number) => `${'s'.repeat(70)}${String.fromCharCode(103 + (i % 20))}${String.fromCharCode(103 + Math.floor(i / 20))}`
    for (let i = 0; i < 200; i++) C.noteSyncCall('readFileSync', long(i), 'F:', 300 - i)
    for (let i = 0; i < 300; i++) ops.timedStart(`${'p'.repeat(70)}${i}.exe`, () => { now += 1 })
    const procs = { fromMs: 1, rows: Array.from({ length: 80 }, (_, i) => [`Utility ${'q'.repeat(30)}${i}`, 1_000 + i, 500] as [string, number, number]) }
    const text = C.takeSyncCountsLine('2.1.3-beta.40', 3_600_000, { procs, window: { hiddenMin: 0, unfocusedMin: 10, focusedMin: 50 } })!
    expect(text.length).toBeLessThanOrEqual(C.MAX_LINE_CHARS)
    const line = JSON.parse(text)
    // The window's three figures are never what is dropped to fit.
    expect(line.window).toEqual({ hiddenMin: 0, unfocusedMin: 10, focusedMin: 50 })
    // No program start or call is lost to the cut: the rest is one row.
    expect(line.starts.reduce((n: number, r: unknown[]) => n + (r[1] as number), 0)).toBe(300)
    expect(line.rows.reduce((n: number, r: unknown[]) => n + (r[3] as number), 0)).toBe(200)
  })

  it('every group at its own cap still fits: the starts keep 40 rows, the processes 24', () => {
    C.setSyncCountsOn(true, 0)
    for (let i = 0; i < 100; i++) ops.timedStart(`prog${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}.exe`, () => { now += 1 + (i % 7) })
    const procs = { fromMs: 1, rows: Array.from({ length: 60 }, (_, i) => [`Utility w${i}`, 100 - i, 50] as [string, number, number]) }
    const line = JSON.parse(C.takeSyncCountsLine('2.1.3-beta.40', 3_600_000, { procs })!)
    expect(line.starts.length).toBeLessThanOrEqual(41)
    expect(line.starts[line.starts.length - 1][0]).toBe('other')
    expect(line.starts.reduce((n: number, r: unknown[]) => n + (r[1] as number), 0)).toBe(100)
    expect(line.procs.rows.length).toBeLessThanOrEqual(25)
    expect(line.procs.rows[0]).toEqual(['Utility w0', 100, 50])
  })
})
