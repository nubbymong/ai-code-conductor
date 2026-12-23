// The reading once a minute (#849): one line of app.log with each of the app's
// processes (private memory, working set, processor use), the counts the app
// holds, the window's state and what happened since the last reading. Made-up
// processes, a clock the test moves, no real wait.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createLogMinute, minuteCounts, processLabel, workerNamesByPid, type LogMinuteDeps, type MinuteMetric } from '../../../src/main/log-minute'
import { mark, noteWindowState, takeMarks, _resetLogMarksForTest } from '../../../src/main/log-marks'
import { noteWorkEvent, workAtWork, _resetBackgroundContextForTest } from '../../../src/main/background-context'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const MB = 1024
const MINUTE = 60_000
// Taken before any test fakes the clock: what a reading really costs on the computer that runs this.
const hrtime = process.hrtime.bigint.bind(process.hrtime)
/** A process as Electron's list gives it; `priv` left out where the system gives none. */
function proc(pid: number, type: string, cpu: number, priv: number | undefined, ws: number, extra: Partial<MinuteMetric> = {}): MinuteMetric {
  return { pid, type, creationTime: 1, cpu: { cumulativeCPUUsage: cpu }, memory: { workingSetSize: ws * MB, ...(priv === undefined ? {} : { privateBytes: priv * MB }) }, ...extra }
}

let at = 0
let cost = 0
let metrics: MinuteMetric[] = []
let lines: string[] = []
let warns: string[] = []
let hours: Array<{ atMs: number; fromMs: number; rows: Array<[string, number, number]> }> = []

function deps(over: Partial<LogMinuteDeps> = {}): LogMinuteDeps {
  return {
    metrics: () => { cost += 3; return metrics },
    ownPrivateKb: async () => 7 * MB,
    heapBytes: () => 118 * 1024 * 1024,
    workers: () => undefined,
    counts: () => ({ sessions: 5, terminals: 5, agents: 2, workflows: 1 }),
    now: () => at,
    clock: () => cost,
    startedAt: at,
    hour: (h) => { hours.push(h) },
    log: (l) => { lines.push(l) },
    warn: (l) => { warns.push(l) },
    ...over,
  }
}

/** Moves the clock and the timers together. */
async function pass(ms: number): Promise<void> {
  at += ms
  await vi.advanceTimersByTimeAsync(ms)
}

const WORKERS = [
  proc(40, 'Utility', 0, 88, 97, { name: 'ccc-transcripts', serviceName: 'node.mojom.NodeService' }),
  proc(41, 'Utility', 0, 61, 70, { name: 'ccc-tokenomics', serviceName: 'node.mojom.NodeService' }),
  proc(42, 'Utility', 0, 44, 52, { name: 'ccc-hooks-gateway', serviceName: 'node.mojom.NodeService' }),
]
const busy = (seconds: number): MinuteMetric[] => [
  proc(1, 'Browser', 10 + 0.54 * seconds, 301, 322),
  proc(2, 'Tab', 100 + 1.26 * seconds, 604, 668),
  proc(3, 'GPU', 50 + 0.36 * seconds, 212, 240),
  { ...WORKERS[0], cpu: { cumulativeCPUUsage: 5 + 0.06 * seconds } },
  WORKERS[1],
  WORKERS[2],
]

beforeEach(() => {
  vi.useFakeTimers()
  at = 1_000_000_000
  cost = 0
  metrics = busy(0)
  lines = []
  warns = []
  hours = []
  _resetLogMarksForTest()
  noteWindowState('front')
})
afterEach(() => { vi.useRealTimers() })

describe('the line of a minute', () => {
  it('reads letter for letter: the processes, the counts, the window, what happened and what the reading took', async () => {
    const minute = createLogMinute(deps())
    minute.start()
    await pass(MINUTE)
    lines.length = 0
    metrics = busy(1)
    mark('paste')
    mark('page', 'machines')
    await pass(MINUTE)
    expect(lines).toEqual(['[minute] main=301/322MB,0.9%(heap 118) window=604/668MB,2.1% gpu=212/240MB,0.6% transcripts=88/97MB,0.1% usage=61/70MB,0.0% hooks=44/52MB,0.0%; sessions 5, agents 2, workflows 1; window front; since: paste 1, page machines; 3 ms'])
    minute.stop()
  })

  it('adds two of a kind, with their number, and finds a worker with no name by its row', async () => {
    metrics = [
      proc(1, 'Browser', 0, 300, 320),
      proc(2, 'Tab', 0, 100, 110),
      proc(3, 'Tab', 0, 200, 220),
      proc(7, 'Utility', 0, 88, 97, { name: null as unknown as string, serviceName: 'node.mojom.NodeService' }),
      proc(8, 'Utility', 0, 20, 30, { name: 'Network Service', serviceName: 'network.mojom.NetworkService' }),
    ]
    const minute = createLogMinute(deps({ workers: () => workerNamesByPid([{ id: 'logging', pid: 7 }]), counts: () => ({ sessions: 2, terminals: 3, agents: null, workflows: null }) }))
    minute.start()
    await pass(MINUTE)
    expect(lines).toEqual(['[minute] main=300/320MB,0.0%(heap 118) window x2=300/330MB,0.0% transcripts=88/97MB,0.0% other=20/30MB,0.0%; sessions 2 (3 terminals), agents -, workflows -; window front; since: -; 3 ms'])
    minute.stop()
  })

  it('writes "-" for a private figure the system does not give, never 0 and never the other figure; main has its own', async () => {
    metrics = [proc(1, 'Browser', 0, undefined, 322), proc(2, 'Tab', 0, undefined, 668), proc(3, 'GPU', 0, undefined, 240)]
    const minute = createLogMinute(deps({ ownPrivateKb: async () => 301 * MB }))
    minute.start()
    await pass(MINUTE)
    expect(lines[0]).toContain('main=301/322MB,0.0%(heap 118) window=-/668MB,0.0% gpu=-/240MB,0.0%;')
    metrics = [proc(1, 'Browser', 0, undefined, 322), { pid: 2, type: 'Tab', cpu: {}, memory: {} }]
    lines.length = 0
    const none = createLogMinute(deps({ ownPrivateKb: async () => null }))
    minute.stop()
    none.start()
    await pass(MINUTE)
    expect(lines[0]).toContain('main=-/322MB,')
    expect(lines[0]).toContain(' window=-/-MB,-%;')
    none.stop()
  })

  it('gives up a reading that never answers after five minutes, and the next one writes its line', async () => {
    metrics = [proc(1, 'Browser', 0, undefined, 322)]
    let answers = false
    const minute = createLogMinute(deps({ ownPrivateKb: () => (answers ? Promise.resolve(301 * MB) : new Promise<number>(() => {})) }))
    minute.start()
    await pass(MINUTE)
    answers = true
    for (let i = 0; i < 4; i++) await pass(MINUTE)
    expect(lines).toEqual([])
    await pass(MINUTE)
    expect(lines).toHaveLength(1)
    minute.stop()
  })

  it('a process that took the id of one that ended counts from its own start: by when it was made, and by a total that went down', async () => {
    const window = (cpu: number, made: number) => [proc(9, 'Tab', cpu, 100, 110, { creationTime: made })]
    metrics = window(30, 1)
    const minute = createLogMinute(deps())
    minute.start()
    await pass(MINUTE)
    // Made later, and it has used more than the one before it.
    metrics = window(36, 2)
    await pass(MINUTE)
    expect(lines[1]).toContain('window=100/110MB,60.0%')
    // The same id and the same time made, and a total that went down: another process.
    metrics = window(6, 2)
    await pass(MINUTE)
    expect(lines[2]).toContain('window=100/110MB,10.0%')
    minute.stop()
  })

  it('says one WARN when a reading fails, is quiet until it works again, and keeps what happened for the next line', async () => {
    let broken = true
    const minute = createLogMinute(deps({ metrics: () => { if (broken) throw new Error('no list'); return metrics } }))
    minute.start()
    mark('compaction')
    await pass(MINUTE)
    await pass(MINUTE)
    expect(lines).toEqual([])
    expect(warns).toEqual(['[minute] the reading failed'])
    broken = false
    await pass(MINUTE)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('since: compaction 1; over 3 min;')
    broken = true
    await pass(MINUTE)
    await pass(MINUTE)
    expect(warns).toHaveLength(2)
    minute.stop()
  })

  it('after eight hours of sleep writes one line that says how long it covers, never the ones that were missed', async () => {
    const minute = createLogMinute(deps())
    minute.start()
    await pass(MINUTE)
    lines.length = 0
    at += 8 * 60 * MINUTE - MINUTE
    await pass(MINUTE)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('; over 480 min; 3 ms')
    await pass(MINUTE)
    expect(lines).toHaveLength(2)
    expect(lines[1]).not.toContain('over')
    minute.stop()
  })

  it('a reading that takes over 100 ms is a WARN, with the same line', async () => {
    const minute = createLogMinute(deps({ metrics: () => { cost += 140; return metrics } }))
    minute.start()
    await pass(MINUTE)
    expect(lines).toEqual([])
    expect(warns).toHaveLength(1)
    expect(warns[0]).toMatch(/^\[minute\] main=.*; 140 ms$/)
    minute.stop()
  })

  it('its timer keeps nothing alive, and a reading under way is not started twice', async () => {
    const unref = vi.fn()
    const real = globalThis.setInterval
    const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms: number) => {
      const t = real(fn, ms)
      return { unref: () => { unref(); return t }, ref: () => t, [Symbol.toPrimitive]: () => Number(t) } as unknown as ReturnType<typeof setInterval>
    }) as typeof setInterval)
    let release: ((kb: number) => void) | null = null
    const reads = vi.fn(() => [proc(1, 'Browser', 0, undefined, 322)])
    const minute = createLogMinute(deps({ metrics: reads, ownPrivateKb: () => new Promise<number>((resolve) => { release = resolve }) }))
    minute.start()
    expect(unref).toHaveBeenCalledTimes(1)
    spy.mockRestore()
    await pass(MINUTE)
    await pass(MINUTE)
    expect(reads).toHaveBeenCalledTimes(1)
    release!(301 * MB)
    await vi.advanceTimersByTimeAsync(0)
    expect(lines).toHaveLength(1)
    minute.stop()
  })

  it('counts each kind of what happened once, and forgets it after the line', async () => {
    const minute = createLogMinute(deps())
    minute.start()
    mark('paste', 3)
    mark('paste', 11)
    mark('compaction')
    mark('locked')
    await pass(MINUTE)
    await pass(MINUTE)
    expect(lines[0]).toContain('since: paste 2 (14 KB), compaction 1, locked;')
    expect(lines[1]).toContain('since: -;')
    expect(takeMarks()).toEqual([])
    minute.stop()
  })

  it('keeps the last reading it made, for Services to use as its first point', async () => {
    const minute = createLogMinute(deps())
    expect(minute.last()).toBeNull()
    minute.start()
    await pass(MINUTE)
    expect(minute.last()).toEqual({ metrics: busy(0), at: cost })
    minute.stop()
  })
})

describe('what it hands the week, once an hour', () => {
  it('one entry an hour, in the old shape: each process\'s label, CPU seconds in the hour and working set in MB', async () => {
    const t0 = at
    metrics = [proc(1, 'Browser', 0, 301, 300), proc(2, 'Tab', 0, 600, 500), proc(4, 'Utility', 0, 88, 90, { name: 'ccc-tokenomics' })]
    const minute = createLogMinute(deps())
    minute.start()
    for (let i = 1; i <= 60; i++) {
      metrics = [proc(1, 'Browser', 0.1 * i, 301, 300), proc(2, 'Tab', 6 * i, 600, 500), proc(4, 'Utility', 0.2 * i, 88, 90, { name: 'ccc-tokenomics' })]
      await pass(MINUTE)
    }
    expect(hours).toEqual([{ atMs: t0 + 60 * MINUTE, fromMs: t0, rows: [['Tab', 360, 500], ['Utility ccc-tokenomics', 12, 90], ['Browser', 6, 300]] }])
    for (let i = 61; i <= 120; i++) await pass(MINUTE)
    expect(hours).toHaveLength(2)
    expect(hours[1].fromMs).toBe(hours[0].atMs)
    expect(hours[1].rows.every((r) => r[1] === 0)).toBe(true)
    minute.stop()
  })

  it('the hour gives each process the memory of its last reading, not of its first', async () => {
    const minute = createLogMinute(deps())
    minute.start()
    for (let i = 1; i <= 60; i++) {
      metrics = [proc(1, 'Browser', i, 301, 300 + i)]
      await pass(MINUTE)
    }
    expect(hours.map((h) => h.rows)).toEqual([[['Browser', 60, 360]]])
    minute.stop()
  })
})

describe('the names of the processes', () => {
  it('a utility by its plain name, else its worker row; never a path, an id or a title', () => {
    expect(processLabel({ pid: 9, type: 'Utility', serviceName: 'C:\\Users\\Ann\\SECRET\\worker.exe --token=abc123456789' })).toBe('Utility')
    expect(processLabel({ pid: 11, type: 'Tab', name: 'Quarterly pricing plan' })).toBe('Tab')
    expect(processLabel({ pid: 10, type: 'Utility', name: 'node.mojom.NodeService', serviceName: 'node.mojom.NodeService' })).toBe('Utility')
    expect(processLabel({ pid: 12, type: 'Utility', name: 'Node Utility Process' }, new Map([[12, 'ccc-transcripts']]))).toBe('Utility ccc-transcripts')
    expect(processLabel({ pid: 13, type: 'Utility', name: 'Network Service' })).toBe('Utility Network Service')
  })

  it('the three workers by the pids their Services rows give', () => {
    const known = workerNamesByPid([{ id: 'tokenomics', pid: 120 }, { id: 'logging', pid: 121 }, { id: 'hooks', pid: 129 }, { id: 'mcp', pid: 5 }, { id: 'watchdog', pid: null }, { id: 'logging', pid: 0 }])
    expect([...known.entries()].sort((a, b) => a[0] - b[0])).toEqual([[120, 'ccc-tokenomics'], [121, 'ccc-transcripts'], [129, 'ccc-hooks-gateway']])
    expect(workerNamesByPid(undefined).size).toBe(0)
  })

  it('a reading that cannot be used is left out of the figures, never made up', async () => {
    metrics = [
      { pid: 1, type: 'Tab', cpu: {}, memory: { workingSetSize: 2 * MB } },
      { pid: 2, type: 'GPU', cpu: { cumulativeCPUUsage: -4 }, memory: { workingSetSize: Number.NaN } },
      null as unknown as MinuteMetric,
      { type: 'Browser' } as unknown as MinuteMetric,
    ]
    const minute = createLogMinute(deps({ ownPrivateKb: async () => null }))
    minute.start()
    await pass(MINUTE)
    expect(lines[0]).toContain('window=-/2MB,-% gpu=-/-MB,-%;')
    minute.stop()
  })
})

describe('the counts', () => {
  it('sessions are tabs with a running terminal; agents and workflows are "-" until an open session has sent an event', () => {
    const work = vi.fn((ids: readonly string[]) => ({ agents: ids.length, workflows: 1 }))
    expect(minuteCounts(['a1', 'a1-partner', 'b2'], () => false, work)).toEqual({ sessions: 2, terminals: 3, agents: null, workflows: null })
    expect(work).not.toHaveBeenCalled()
    expect(minuteCounts(['a1', 'b2'], (id) => id === 'b2', work)).toEqual({ sessions: 2, terminals: 2, agents: 2, workflows: 1 })
    expect(minuteCounts([], () => true, work)).toEqual({ sessions: 0, terminals: 0, agents: null, workflows: null })
  })

  it('a tab counts once whichever partner terminals it has: the one on its machine and the one on this computer', () => {
    const ids = ['a1', 'a1-partner', 'b2', 'b2-partner-here', 'c3-partner-here']
    expect(minuteCounts(ids, () => false, vi.fn(() => ({ agents: 0, workflows: 0 })))).toMatchObject({ sessions: 3, terminals: 5 })
  })
})

describe('what a reading costs', () => {
  it('with 25 sessions, each with a partner terminal and an agent at work: a few milliseconds at most', async () => {
    const tabs = Array.from({ length: 25 }, (_v, i) => i.toString(16).padStart(24, '0'))
    _resetBackgroundContextForTest()
    for (const sessionId of tabs) noteWorkEvent({ sessionId, event: 'SubagentStart', agentId: 'a1', payload: {}, ts: 0 })
    const ids = tabs.flatMap((id) => [id, `${id}-partner`])
    const minute = createLogMinute(deps({ counts: () => minuteCounts(ids, () => true, workAtWork), hour: undefined }))
    minute.start()
    const READINGS = 100
    const before = hrtime()
    for (let i = 0; i < READINGS; i++) {
      metrics = busy(i)
      await pass(MINUTE)
    }
    const each = Number(hrtime() - before) / 1e6 / READINGS
    minute.stop()
    _resetBackgroundContextForTest()
    expect(lines).toHaveLength(READINGS)
    expect(lines.at(-1)).toContain('sessions 25 (50 terminals), agents 25, workflows 0')
    // Printed for the report of this work: the app's own part of a reading, the test's clock moves included. Electron's
    // process list, which the app's line times with it, is not part of this.
    process.stdout.write(`[log-minute] one reading with 25 sessions: ${each.toFixed(3)} ms (${process.platform} ${process.arch})\n`)
    expect(each).toBeLessThan(50)
  })

  it('starts no program and no thread', () => {
    for (const file of ['log-minute.ts', 'log-marks.ts']) {
      const text = readFileSync(resolve(__dirname, '..', '..', '..', 'src', 'main', file), 'utf8')
      expect(text, file).not.toMatch(/from '(node:)?(child_process|worker_threads)'|\brequire\(|\bimport\b[^\n]*\butilityProcess\b/)
    }
  })
})
