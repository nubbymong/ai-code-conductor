/**
 * [host] The restore reading of the performance harness (scripts/perf, 2.1.3-beta.42, WAIT42 PR 7, #825: every session back behind one
 * cover): N sessions saved and started again, read from outside the app. lib/restore.cjs's arithmetic (starts in flight, the memory peak
 * beside the level a minute after, the holds of main's thread, the judgement against the PR's targets and its table), the probe that
 * runs in main (against stand-ins for ipcMain's table, webContents and the timer), the options and the plan that ask for it, and where
 * the CI probes ask for it.
 *
 * Pure functions and stand-ins: nothing is started or connected to, nothing is written.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'run-matrix.cjs'))

type Spawn = { id: string; t0: number; t1: number | null; first: number | null; error?: boolean }
type Reading = Record<string, any>
const R = req('./lib/restore.cjs') as {
  TARGETS: { startsInFlight: number; peakOverLevelPct: number; holdMs: number }
  LEVEL_AFTER_SEC: number
  LEVEL_UNTIL_SEC: number
  beganByItself: (spawnCount: number, n: number) => boolean
  inFlight: (spawns: Spawn[], endAt: number, limit?: number) => { starts: number; max: number; overLimitMs: number; noEnd: number }
  holdsOf: (lag: unknown, from: number, to: number, limitMs?: number) => { measured: boolean; over: number | null; longestMs: number | null; all: unknown[] }
  appSeries: (rows: Array<Record<string, unknown>>, o?: Record<string, unknown>) => Array<{ t: number; bytes: number; count: number }>
  peakAndLevel: (series: Array<{ t: number; bytes: number; count: number }>, from: number, to: number) => Reading
  readRestore: (c: Record<string, unknown>) => Reading
  judge: (r: Reading | null, before?: Reading | null) => { flight: boolean | null; memory: boolean | null; holds: boolean | null }
  renderRestore: (builds: Array<{ label: string; restore: Reading[] }>) => string[]
}
const PP = req('./lib/page-probes.cjs') as {
  installRestoreProbe: (g: Record<string, any>, electron: unknown, everyMs?: number, minHoldMs?: number) => number
  readRestoreProbe: (g: Record<string, any>) => Reading | null
  stopRestoreProbe: (g: Record<string, any>) => boolean
}
const M = req('./run-matrix.cjs') as {
  parseOptions: (argv: string[]) => Record<string, any>
  planMatrix: (o: Record<string, any>) => Array<{ id: string; kind: string; n: number; phases: unknown[] }>
  planSeconds: (runs: unknown[], o: Record<string, any>) => number
  RESTORE_SECONDS: number
}

const MB = 1024 * 1024
const sp = (id: string, t0: number, first: number | null, t1: number | null = null): Spawn => ({ id, t0, t1, first })

describe('whether the app began the sessions by itself', () => {
  it('the tab in front starting alone is not it: a build that waits for a click on the rest is opened by the harness', () => {
    expect(R.beganByItself(0, 20)).toBe(false)
    expect(R.beganByItself(1, 20)).toBe(false)
  })

  it('a second start is: the cover starts them behind itself', () => {
    expect(R.beganByItself(2, 20)).toBe(true)
    expect(R.beganByItself(20, 20)).toBe(true)
  })

  it('with one session saved, its start is all there is to see; nothing seen is not it', () => {
    expect(R.beganByItself(1, 1)).toBe(true)
    expect(R.beganByItself(0, 1)).toBe(false)
    expect(R.beganByItself(Number.NaN, 20)).toBe(false)
  })

  it('run-matrix asks it of the probe\'s count, not of any start seen', () => {
    const src = readFileSync(join(PERF, 'run-matrix.cjs'), 'utf8')
    expect(src).toContain('R.beganByItself(probe.spawns.length, run.n)')
    expect(src).not.toContain('probe.spawns.length > 0) startedBy')
  })
})

describe('the starts in flight', () => {
  it('counts a start from the call to its first output, and the most at once', () => {
    // Three that overlap, then a fourth that begins as the first ends: never four at once.
    const r = R.inFlight([sp('a', 0, 1000), sp('b', 100, 1100), sp('c', 200, 1200), sp('d', 1000, 2000)], 5000)
    expect(r).toEqual({ starts: 4, max: 3, overLimitMs: 0, noEnd: 0 })
  })

  it('reads four at once as four, and the time more than three were under way', () => {
    const r = R.inFlight([sp('a', 0, 1000), sp('b', 100, 1100), sp('c', 200, 1200), sp('d', 300, 1300)], 5000)
    expect(r.max).toBe(4)
    // Four from 300 ms to 1000 ms.
    expect(r.overLimitMs).toBe(700)
  })

  it('ends a start whose first output never came at its answer, and one never answered at the end of the reading', () => {
    const r = R.inFlight([sp('a', 0, null, 400), sp('b', 100, null, null)], 3000)
    expect(r.noEnd).toBe(1)
    expect(r.max).toBe(2)
    // The second stays in flight to the end: one alone from 400 ms on.
    expect(R.inFlight([sp('b', 100, null, null)], 3000).max).toBe(1)
  })

  it('is empty with no start, and ignores a row with no call time', () => {
    expect(R.inFlight([], 10)).toEqual({ starts: 0, max: 0, overLimitMs: 0, noEnd: 0 })
    expect(R.inFlight([{ id: 'x', t0: null as unknown as number, t1: null, first: null }], 10).starts).toBe(0)
  })

  it('twenty starts begun one after another, each lasting a second, are never more than three if the app gates them at three', () => {
    const spawns: Spawn[] = []
    for (let i = 0; i < 20; i++) spawns.push(sp(`s${i}`, Math.floor(i / 3) * 1000, Math.floor(i / 3) * 1000 + 1000))
    expect(R.inFlight(spawns, 60000).max).toBe(3)
    // The same twenty begun at 100 ms steps, as a fast clicker's, overlap far more.
    const fast: Spawn[] = []
    for (let i = 0; i < 20; i++) fast.push(sp(`f${i}`, i * 100, i * 100 + 1000))
    expect(R.inFlight(fast, 60000).max).toBeGreaterThan(R.TARGETS.startsInFlight)
  })
})

describe('the holds of main\'s thread', () => {
  const lag = { everyMs: 20, ticks: 5000, maxMs: 400, holds: [{ at: 1000, ms: 120 }, { at: 2000, ms: 260 }, { at: 3000, ms: 400 }, { at: 9000, ms: 800 }] }

  it('counts those over the limit inside the reading, and names the longest', () => {
    const h = R.holdsOf(lag, 500, 4000)
    expect(h.measured).toBe(true)
    expect(h.over).toBe(2)
    expect(h.longestMs).toBe(400)
    // The one at 9000 is outside the reading.
    expect(R.holdsOf(lag, 500, 4000).all).toHaveLength(3)
  })

  it('reads none when there was none, and not measured when the timer never ran, never 0', () => {
    expect(R.holdsOf({ everyMs: 20, ticks: 100, maxMs: 5, holds: [] }, 0, 100)).toMatchObject({ measured: true, over: 0, longestMs: 0 })
    expect(R.holdsOf(null, 0, 100)).toMatchObject({ measured: false, over: null, longestMs: null })
    expect(R.holdsOf({ everyMs: 20, ticks: 0, maxMs: 0, holds: [] }, 0, 100).measured).toBe(false)
  })
})

describe('the memory peak beside the level a minute after', () => {
  const row = (t: number, pid: number, name: string, priv: number, cmd?: string, created = 1000) => ({ t, pid, name, created, privateBytes: priv, ...(cmd ? { cmd } : {}) })

  it('sums the app\'s own processes and what the sessions run, and leaves out the harness, Defender and others', () => {
    const rows = [
      row(2000, 1, 'AI Code Conductor.exe', 100 * MB, 'C:\\app\\AI Code Conductor.exe'),
      row(2000, 2, 'AI Code Conductor.exe', 200 * MB, '"AI Code Conductor.exe" --type=renderer'),
      row(2000, 3, 'node.exe', 40 * MB, 'node C:\\root\\fake-claude.js --resume abc'),
      row(2000, 4, 'node.exe', 30 * MB, 'node C:\\repo\\scripts\\perf\\load-sidecar.cjs'),
      row(2000, 5, 'powershell.exe', 50 * MB, 'powershell -File C:\\repo\\scripts\\perf\\sample-processes.ps1'),
      row(2000, 6, 'MsMpEng.exe', 500 * MB, ''),
      row(2000, 7, 'node.exe', 25 * MB, 'node something-else.js'),
    ]
    const s = R.appSeries(rows, { since: 0, bucketMs: 2000 })
    expect(s).toEqual([{ t: 2000, bytes: 340 * MB, count: 3 }])
  })

  it('keeps a process\'s command line from its first tick for the ticks after (the sampler writes it once)', () => {
    const rows = [row(2000, 3, 'node.exe', 40 * MB, 'node C:\\root\\fake-claude.js --resume abc'), row(4000, 3, 'node.exe', 41 * MB)]
    expect(R.appSeries(rows, { bucketMs: 2000 }).map((x) => x.count)).toEqual([1, 1])
  })

  it('ignores a process that started before the app did, and a reused pid is its own process', () => {
    const rows = [row(2000, 1, 'AI Code Conductor.exe', 100 * MB, undefined, 500), row(2000, 2, 'AI Code Conductor.exe', 100 * MB, undefined, 5000)]
    expect(R.appSeries(rows, { since: 1000, bucketMs: 2000 })[0].count).toBe(1)
  })

  it('reads the peak while the restore ran and the level as the mean of the ticks 50 to 70 s after its end', () => {
    const series = [
      { t: 0, bytes: 600 * MB, count: 10 }, { t: 5000, bytes: 1200 * MB, count: 30 }, { t: 9000, bytes: 1000 * MB, count: 30 },
      { t: 10000 + 50000, bytes: 1000 * MB, count: 30 }, { t: 10000 + 60000, bytes: 1040 * MB, count: 30 }, { t: 10000 + 70000, bytes: 1060 * MB, count: 30 },
      // 20 s after the end: neither the peak's nor the level's.
      { t: 10000 + 20000, bytes: 5000 * MB, count: 99 },
    ]
    const r = R.peakAndLevel(series, 0, 10000)
    expect(r.peakMb).toBe(1200)
    expect(r.levelMb).toBe(1033.3)
    expect(r.overPct).toBe(16.1)
    expect(r.processesPeak).toBe(30)
  })

  it('is not measured with no tick in the restore or none a minute after, never 0', () => {
    expect(R.peakAndLevel([], 0, 1000)).toMatchObject({ peakMb: null, levelMb: null, overPct: null })
    expect(R.peakAndLevel([{ t: 100, bytes: MB, count: 1 }], 0, 1000).overPct).toBeNull()
  })
})

describe('one run\'s reading and its judgement against the targets', () => {
  const series = [{ t: 1000, bytes: 1000 * MB, count: 20 }, { t: 4000, bytes: 1050 * MB, count: 30 }, { t: 70000, bytes: 1000 * MB, count: 30 }]
  const base = {
    n: 20, shownAt: 0, resumedAt: 500, endAt: 20000, startedBy: 'app', live: 20, cover: { seen: true, seenAt: 800, goneAt: 20000 },
    wrapped: { spawn: 1, send: 1 }, series,
    spawns: [sp('a', 600, 1500), sp('b', 700, 1600), sp('c', 800, 1700), sp('d', 1500, 2500)],
    lag: { everyMs: 20, ticks: 1000, maxMs: 90, holds: [] },
  }

  it('meets all three when three at most were in flight, the peak is within 10 % and main was not held', () => {
    const r = R.readRestore(base)
    expect(r.shownToEndMs).toBe(20000)
    expect(r.resumeToEndMs).toBe(19500)
    expect(r.cover).toEqual({ seen: true, ms: 19200 })
    expect(r.flight.max).toBe(3)
    expect(r.memory.overPct).toBe(5)
    expect(R.judge(r)).toEqual({ flight: true, memory: true, holds: true })
  })

  it('does not meet them when four start at once, the peak is far over and main was held', () => {
    const r = R.readRestore({ ...base, spawns: [sp('a', 600, 1500), sp('b', 650, 1600), sp('c', 700, 1700), sp('d', 750, 2500)], series: [{ t: 1000, bytes: 1500 * MB, count: 20 }, { t: 70000, bytes: 1000 * MB, count: 30 }], lag: { everyMs: 20, ticks: 1000, maxMs: 700, holds: [{ at: 900, ms: 700 }] } })
    expect(R.judge(r)).toEqual({ flight: false, memory: false, holds: false })
  })

  it('judges the holds against the build before: a hold the build before has too is not new', () => {
    const held = R.readRestore({ ...base, lag: { everyMs: 20, ticks: 1000, maxMs: 700, holds: [{ at: 900, ms: 700 }] } })
    const clean = R.readRestore(base)
    expect(R.judge(held, held).holds).toBe(true)
    expect(R.judge(held, clean).holds).toBe(false)
    expect(R.judge(clean, held).holds).toBe(true)
  })

  it('gives no figure for what it could not see: the spawn call not wrapped, no end, no timer', () => {
    expect(R.readRestore({ ...base, wrapped: { spawn: 0, send: 1 } }).flight).toBeNull()
    const noEnd = R.readRestore({ ...base, endAt: null })
    expect(noEnd).toMatchObject({ ended: false, shownToEndMs: null, flight: null, memory: null, holds: null })
    expect(R.judge(noEnd)).toEqual({ flight: null, memory: null, holds: null })
    expect(R.readRestore({ ...base, lag: null }).holds.measured).toBe(false)
  })

  it('a build with no cover is read the same way, its tabs opened by the harness', () => {
    const r = R.readRestore({ ...base, startedBy: 'clicks', cover: { seen: false, seenAt: null, goneAt: null } })
    expect(r.startedBy).toBe('clicks')
    expect(r.cover).toEqual({ seen: false, ms: null })
  })
})

describe('the table', () => {
  const reading = (over: Partial<Reading> = {}): Reading => ({
    n: 20, startedBy: 'app', live: 20, ended: true, cover: { seen: true, ms: 19000 }, shownToEndMs: 21000, resumeToEndMs: 20000, spawnSeen: true,
    flight: { starts: 20, max: 3, overLimitMs: 0, noEnd: 0 }, memory: { peakMb: 1500, levelMb: 1450, overPct: 3.4, processesPeak: 70, processesLevel: 68, ticks: { during: 9, after: 10 } },
    holds: { measured: true, over: 0, longestMs: 130, all: [] }, ...over,
  })

  it('is empty with no reading, and names the targets and each figure with its verdict', () => {
    expect(R.renderRestore([{ label: 'a', restore: [] }])).toEqual([])
    const md = R.renderRestore([
      { label: '2.1.3-beta.41', restore: [reading({ startedBy: 'clicks', cover: { seen: false, ms: null }, flight: { starts: 20, max: 20, overLimitMs: 4000, noEnd: 0 }, holds: { measured: true, over: 2, longestMs: 400, all: [] } })] },
      { label: 'candidate', restore: [reading(), reading()] },
    ]).join('\n')
    expect(md).toContain('## The restore reading')
    expect(md).toContain('at most 3 CLI or ssh starts in flight at once')
    expect(md).toContain('at most 10 % over the level')
    expect(md).toContain('over 250 ms that the build before does not have')
    expect(md).toContain('| 2.1.3-beta.41 | clicks | 20 | 21 | none | 20 of 20 (NOT MET)')
    expect(md).toContain('candidate (run 2)')
    expect(md).toContain('3 of 20 (met)')
    expect(md).toContain('1500 MB, level 1450 MB: 3.4 % (met)')
    expect(md).toContain('0 over 250 ms, longest 130 ms (met)')
  })

  it('says not measured for what was not read, never a 0', () => {
    const md = R.renderRestore([{ label: 'x', restore: [reading({ flight: null, memory: null, holds: { measured: false, over: null, longestMs: null, all: [] } })] }]).join('\n')
    expect(md.match(/not measured/g)!.length).toBeGreaterThanOrEqual(3)
    expect(md).not.toMatch(/NOT MET/)
  })
})

describe('the probe that runs in main', () => {
  afterEach(() => { vi.useRealTimers() })

  function stand() {
    const calls: unknown[][] = []
    let resolveSpawn: (v?: unknown) => void = () => {}
    const handlers = new Map<string, (...a: unknown[]) => unknown>([['pty:spawn', (...a: unknown[]) => { calls.push(a); return new Promise((r) => { resolveSpawn = r }) }], ['pty:other', () => 'other']])
    const sent: unknown[][] = []
    class WC { send(...a: unknown[]) { sent.push(a) } }
    const electron = { ipcMain: { _invokeHandlers: handlers }, webContents: { getAllWebContents: () => [new WC()] } }
    return { handlers, electron, calls, sent, resolveSpawn: () => resolveSpawn(), wc: electron.webContents.getAllWebContents()[0] as WC }
  }

  it('wraps pty:spawn, times its answer and the session\'s first output, and passes everything straight through', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    const g: Record<string, any> = {}
    const s = stand()
    PP.installRestoreProbe(g, s.electron)
    expect(PP.readRestoreProbe(g)!.wrapped).toEqual({ spawn: 1, send: 1 })
    const out = s.handlers.get('pty:spawn')!({ sender: 1 }, 'sess-1', { cwd: 'x' })
    expect(s.calls[0]).toEqual([{ sender: 1 }, 'sess-1', { cwd: 'x' }])
    vi.setSystemTime(10_300)
    s.resolveSpawn()
    await out
    vi.setSystemTime(10_450)
    s.wc.send('pty:data:sess-1', 'hello')
    s.wc.send('pty:data:sess-1', 'again')
    s.wc.send('pty:data:unknown', 'x')
    s.wc.send('statusline:update', {})
    expect(s.sent.map((x) => x[0])).toEqual(['pty:data:sess-1', 'pty:data:sess-1', 'pty:data:unknown', 'statusline:update'])
    expect(s.handlers.get('pty:other')!()).toBe('other')
    const r = PP.readRestoreProbe(g)!
    expect(r.spawns).toEqual([{ id: 'sess-1', t0: 10_000, t1: 10_300, first: 10_450, error: false }])
    PP.stopRestoreProbe(g)
  })

  it('notes a start that failed, and a handler that throws, and still throws it', async () => {
    const g: Record<string, any> = {}
    const handlers = new Map<string, (...a: unknown[]) => unknown>([['pty:spawn', (_e: unknown, id: unknown) => { if (id === 'bad') throw new Error('no'); return Promise.reject(new Error('refused')) }]])
    PP.installRestoreProbe(g, { ipcMain: { _invokeHandlers: handlers } })
    expect(() => handlers.get('pty:spawn')!({}, 'bad')).toThrow('no')
    await expect(handlers.get('pty:spawn')!({}, 'sess-2')).rejects.toThrow('refused')
    await Promise.resolve()
    const r = PP.readRestoreProbe(g)!
    expect(r.spawns.map((x: Spawn) => [x.id, x.error, x.t1 !== null])).toEqual([['bad', true, true], ['sess-2', true, true]])
    PP.stopRestoreProbe(g)
  })

  it('wraps nothing it cannot find (the spawn call is then not counted, never 0), and installs once', () => {
    const g: Record<string, any> = {}
    const at = PP.installRestoreProbe(g, { ipcMain: {} })
    expect(PP.readRestoreProbe(g)!.wrapped).toEqual({ spawn: 0, send: 0 })
    expect(PP.installRestoreProbe(g, { ipcMain: {} })).toBe(at)
    expect(PP.stopRestoreProbe(g)).toBe(true)
    expect(PP.stopRestoreProbe(g)).toBe(false)
    expect(PP.readRestoreProbe({})).toBeNull()
  })

  it('notes a hold of main\'s thread as a late tick of its timer, the timer\'s own period taken off', () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const g: Record<string, any> = {}
    PP.installRestoreProbe(g, undefined, 20, 100)
    // Ordinary ticks, then a hold of 400 ms: the next tick comes 420 ms after the last, 400 late.
    vi.advanceTimersByTime(100)
    vi.setSystemTime(vi.getMockedSystemTime()!.getTime() + 400)
    vi.advanceTimersByTime(20)
    const lag = PP.readRestoreProbe(g)!.lag
    expect(lag.ticks).toBeGreaterThan(4)
    expect(lag.holds.some((h: { ms: number }) => h.ms >= 380 && h.ms <= 420)).toBe(true)
    expect(lag.maxMs).toBeGreaterThanOrEqual(380)
    PP.stopRestoreProbe(g)
  })
})

describe('the options, the plan and the CI probes that ask for it', () => {
  it('is off unless asked for, and --restore-at 20 plans one run of its own after the others', () => {
    expect(M.planMatrix(M.parseOptions(['--probes'])).some((r) => r.kind === 'restore')).toBe(false)
    const o = M.parseOptions(['--probes', '--n', '1,10', '--focus-at', 'none', '--fill-at', 'none', '--restore-at', '20'])
    expect(o.restoreAt).toEqual([20])
    const runs = M.planMatrix(o)
    expect(runs.map((r) => r.id)).toEqual(['n1', 'n10', 'hooks-n10', 'starts', 'restore-n20'])
    expect(runs[runs.length - 1]).toMatchObject({ kind: 'restore', n: 20, phases: [] })
  })

  it('adds its own time to the plan, and refuses a count the harness cannot save', () => {
    const base = ['--probes', '--n', '1', '--focus-at', 'none', '--fill-at', 'none', '--starts', '0', '--hooks-at', 'none']
    const o = M.parseOptions([...base, '--restore-at', '20'])
    const without = M.parseOptions(base)
    expect(M.planSeconds(M.planMatrix(o), o) - M.planSeconds(M.planMatrix(without), without)).toBe(M.RESTORE_SECONDS)
    expect(() => M.parseOptions(['--restore-at', '99'])).toThrow(/--restore-at: 99 is not a whole number from 1 to/)
    expect(() => M.parseOptions(['--restore-at'])).toThrow(/--restore-at needs a value/)
  })

  it('is asked for by the CI probes, twenty sessions, and by nothing else of the CI', () => {
    const src = readFileSync(join(PERF, 'ci-measure.cjs'), 'utf8')
    expect(src).toContain(`'--focus-at', 'none', '--restore-at', '20'`)
    expect(src.match(/--restore-at/g)).toHaveLength(1)
  })

  it('goes into the report: its run is read, its figures are in the build\'s cell, and its table is printed', () => {
    const src = readFileSync(join(PERF, 'report.cjs'), 'utf8')
    expect(src).toContain("runRec.kind === 'restore'")
    expect(src).toContain('RS.renderRestore(builds)')
    expect(src).toContain('restore: analysed.map((j) => j.restore).filter(Boolean)')
  })
})
