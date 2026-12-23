// The app's own usage read (2.1.3-beta.36, lane SVB;
// src/main/services/app-usage.ts), with made-up process metrics and fake
// timers. Nothing of Electron is called:
//  - the grouping is pure: Tab is the window, GPU the GPU, the rest main;
//  - CPU from cumulativeCPUUsage at two points over the time between them,
//    never percentCPUUsage; memory the newer working set, in bytes;
//  - a process seen at only one point counts for memory, not CPU;
//  - one read is exactly two calls of the metrics, USAGE_READ_GAP_MS apart,
//    reads asked together share one, and no timer is left after.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { createAppUsageReader, groupAppUsage, groupOf, type AppMetric } from '../../../src/main/services/app-usage'
import { USAGE_READ_GAP_MS } from '../../../src/shared/service-health'

const m = (pid: number, type: string, cpuSeconds: number | undefined, kb: number, percent = 99): AppMetric & { cpu: { percentCPUUsage: number; cumulativeCPUUsage?: number } } =>
  ({ pid, type, cpu: { percentCPUUsage: percent, ...(cpuSeconds !== undefined ? { cumulativeCPUUsage: cpuSeconds } : {}) }, memory: { workingSetSize: kb } })

describe('the grouping', () => {
  it('Tab is the window, GPU the GPU, everything else main', () => {
    expect(groupOf('Tab')).toBe('window')
    expect(groupOf('GPU')).toBe('gpu')
    for (const t of ['Browser', 'Utility', 'Zygote', 'Sandbox helper', 'Pepper Plugin', 'Unknown']) expect(groupOf(t)).toBe('main')
  })

  it('CPU from the cumulative seconds over the time between, memory the newer working set in bytes', () => {
    const first = [m(1, 'Browser', 10, 300_000), m(2, 'Utility', 2, 50_000), m(3, 'Tab', 20, 200_000), m(4, 'GPU', 5, 100_000)]
    // 400 ms later: Browser +0.004 s (1 %), Utility +0.002 s (0.5 %), Tab +0.04 s (10 %), GPU +0.008 s (2 %).
    const second = [m(1, 'Browser', 10.004, 310_000), m(2, 'Utility', 2.002, 60_000), m(3, 'Tab', 20.04, 210_000), m(4, 'GPU', 5.008, 110_000)]
    expect(groupAppUsage(first, second, 400, 77)).toEqual({
      at: 77,
      main: { cpu: 150, mem: (310_000 + 60_000) * 1024 },
      window: { cpu: 1000, mem: 210_000 * 1024 },
      gpu: { cpu: 200, mem: 110_000 * 1024 },
      started: null,
    })
  })

  it('carries when the app\'s main process started, in whole ms; anything that is not a time of the clock reads null', () => {
    const a = [m(1, 'Browser', 1, 1)]
    expect(groupAppUsage(a, a, 400, 1, 1_765_000_000_123.7).started).toBe(1_765_000_000_124)
    for (const none of [null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(groupAppUsage(a, a, 400, 1, none as number | null).started).toBeNull()
  })

  it('percentCPUUsage is never read', () => {
    const a = [m(1, 'Browser', 1, 1, 0)]
    const b = [m(1, 'Browser', 1, 1, 87)]
    expect(groupAppUsage(a, b, 400, 1).main.cpu).toBe(0)
    // No cumulative figure: no CPU, whatever the percent says.
    expect(groupAppUsage([m(1, 'Browser', undefined, 1)], [m(1, 'Browser', undefined, 1, 50)], 400, 1).main.cpu).toBeNull()
  })

  it('a process seen at one point only counts for memory, not CPU', () => {
    const first = [m(1, 'Browser', 1, 100), m(9, 'Tab', 5, 40)]
    const second = [m(1, 'Browser', 1.004, 100), m(8, 'Tab', 7, 60)]
    const got = groupAppUsage(first, second, 400, 1)
    // 8 came, 9 went: the window's memory is both, its CPU none of them.
    expect(got.window).toEqual({ cpu: null, mem: (60 + 40) * 1024 })
    expect(got.main.cpu).toBe(100)
  })

  it('a group with no process reads null, never 0; a CPU time that fell or no time between reads none', () => {
    const got = groupAppUsage([m(1, 'Browser', 3, 1)], [m(1, 'Browser', 2, 1)], 400, 1)
    expect(got.main.cpu).toBeNull()
    expect(got.gpu).toEqual({ cpu: null, mem: null })
    expect(groupAppUsage([m(1, 'Browser', 1, 1)], [m(1, 'Browser', 2, 1)], 0, 1).main.cpu).toBeNull()
  })
})

describe('a read', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('calls the metrics exactly twice, USAGE_READ_GAP_MS apart, and leaves no timer', async () => {
    let t = 0
    const lists = [[m(1, 'Browser', 1, 100)], [m(1, 'Browser', 1.004, 100)]]
    let n = 0
    const metrics = vi.fn(() => lists[Math.min(n++, 1)])
    const r = createAppUsageReader({ metrics, now: () => 9, clock: () => t })
    const p = r.read()
    expect(metrics).toHaveBeenCalledTimes(1)
    t = USAGE_READ_GAP_MS
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS - 1)
    expect(metrics).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    const got = await p
    expect(metrics).toHaveBeenCalledTimes(2)
    expect(got.main).toEqual({ cpu: 100, mem: 102_400 })
    expect(got.at).toBe(9)
    expect(got.started).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reads asked while one is under way share it; a read after it is a new one', async () => {
    const metrics = vi.fn(() => [m(1, 'Browser', 1, 100)])
    const r = createAppUsageReader({ metrics, now: () => 1, clock: () => 0 })
    const p1 = r.read()
    const p2 = r.read()
    expect(p2).toBe(p1)
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS)
    await p1
    expect(metrics).toHaveBeenCalledTimes(2)
    const p3 = r.read()
    expect(p3).not.toBe(p1)
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS)
    await p3
    expect(metrics).toHaveBeenCalledTimes(4)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the start time', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('a read carries the time the reader was given, read at each read', async () => {
    let at = 1_765_000_000_000
    const r = createAppUsageReader({ metrics: () => [], now: () => 1, clock: () => 0, started: () => at })
    const p = r.read()
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS)
    expect((await p).started).toBe(1_765_000_000_000)
    at += 5
    const q = r.read()
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS)
    expect((await q).started).toBe(1_765_000_000_005)
  })
})
