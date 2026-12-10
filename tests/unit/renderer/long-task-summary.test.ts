// beta.34 freeze tracking, item 3: the window's long tasks, summarised per
// minute (how many, their total, the longest), never kept per task; the last
// 15 minutes only; read back for a span by the page global main calls. The
// observer is a stand-in that hands the entries a test gives it.
import { describe, it, expect } from 'vitest'
import { createLongTaskBuckets, installLongTaskSummary, KEEP_MINUTES, LONG_TASKS_GLOBAL } from '../../../src/renderer/lib/long-task-summary'

const MIN = 60_000
const T0 = 1_800_000_000_000 // a minute boundary (Date.now() time)

describe('minute buckets', () => {
  it('sums the tasks of the minutes a span touches, and only those', () => {
    const b = createLongTaskBuckets(T0)
    b.add({ startTime: 1_000, duration: 120 })
    b.add({ startTime: 20_000, duration: 300 })
    b.add({ startTime: MIN + 5_000, duration: 80 })
    b.add({ startTime: 3 * MIN, duration: 900 })
    expect(b.summary(T0 + 10_000, T0 + MIN + 30_000)).toEqual({ fromMinute: T0, toMinute: T0 + MIN, count: 3, totalMs: 500, longestMs: 300 })
    expect(b.summary(T0 + 3 * MIN, T0 + 3 * MIN)).toMatchObject({ count: 1, longestMs: 900 })
    expect(b.summary(T0 + 10 * MIN, T0 + 11 * MIN)).toMatchObject({ count: 0, totalMs: 0, longestMs: 0 })
  })

  it('keeps one bucket a minute, never a task, and only the last minutes', () => {
    const b = createLongTaskBuckets(T0)
    for (let i = 0; i < 500; i++) b.add({ startTime: 1_000 + i, duration: 60 })
    expect(b.size()).toBe(1)
    b.add({ startTime: (KEEP_MINUTES + 2) * MIN, duration: 70 })
    expect(b.size()).toBe(1)
    expect(b.summary(T0, T0)).toMatchObject({ count: 0 })
  })

  it('ignores an entry that is not a number', () => {
    const b = createLongTaskBuckets(T0)
    b.add({ startTime: Number.NaN, duration: 10 })
    b.add({ startTime: 1, duration: -5 })
    expect(b.size()).toBe(0)
  })
})

describe('installed on the page', () => {
  it('observes long tasks (buffered) and answers main through the page global', () => {
    let feed: ((list: { getEntries(): Array<{ startTime: number; duration: number }> }) => void) | null = null
    const seen: unknown[] = []
    class FakeObserver {
      constructor(cb: typeof feed) { feed = cb }
      observe(opts: unknown) { seen.push(opts) }
    }
    const page: Record<string, unknown> = { PerformanceObserver: FakeObserver, performance: { timeOrigin: T0 } }
    expect(installLongTaskSummary(page)).toBe(true)
    expect(seen).toEqual([{ type: 'longtask', buffered: true }])
    feed!({ getEntries: () => [{ startTime: 2_000, duration: 250 }, { startTime: 4_000, duration: 1_250 }] })
    const read = page[LONG_TASKS_GLOBAL] as (a: unknown, b: unknown) => unknown
    expect(read(T0, T0 + 30_000)).toEqual({ fromMinute: T0, toMinute: T0, count: 2, totalMs: 1_500, longestMs: 1_250 })
    expect(read('x', 1)).toBeNull()
  })

  it('does nothing where there is no observer', () => {
    const page: Record<string, unknown> = { performance: { timeOrigin: T0 } }
    expect(installLongTaskSummary(page)).toBe(false)
    expect(page[LONG_TASKS_GLOBAL]).toBeUndefined()
  })
})
