/**
 * LOG1: the timeline rail's items, made from the per-bucket summary rows
 * (rail_buckets) the logs database keeps, never from every message of a slot.
 *
 * Pure: no database. The SQL that keeps the summary is covered by the native
 * tests (npm run test:unit:native).
 */
import { describe, it, expect } from 'vitest'
import { railItems, RAIL_MAX_ITEMS, type RailBucketRow } from '../../../src/main/logging/rail-items'

/** A bucket of one run: 32 idx a bucket, so the first idx is bucket * 32 + a few. */
const bucket = (runId: number, b: number, counts: Partial<Pick<RailBucketRow, 'nMessage' | 'nTool' | 'nSidechain' | 'nClear'>> = { nMessage: 1 }, firstOffset = 0): RailBucketRow => ({
  runId,
  bucket: b,
  firstIdx: b * 32 + firstOffset,
  firstTs: 1_000_000 + runId * 100_000 + b,
  nMessage: 0,
  nTool: 0,
  nSidechain: 0,
  nClear: 0,
  ...counts,
})
const run = (runId: number, n: number): RailBucketRow[] => Array.from({ length: n }, (_, b) => bucket(runId, b))

describe('railItems', () => {
  it('gives [] for no buckets', () => {
    expect(railItems([])).toEqual([])
  })

  it('RAIL_MAX_ITEMS is 2000', () => {
    expect(RAIL_MAX_ITEMS).toBe(2000)
  })

  it('one run of 10 buckets gives 10 items, one a bucket, in the item shape the rail reads', () => {
    const items = railItems(run(7, 10))
    expect(items).toHaveLength(10)
    expect(items[0]).toEqual({ runId: 7, idx: 0, role: '', kind: 'message', ts: 1_700_000, toolName: null })
    expect(items.map((i) => i.idx)).toEqual(Array.from({ length: 10 }, (_, b) => b * 32))
    expect(Object.keys(items[3]).sort()).toEqual(['idx', 'kind', 'role', 'runId', 'toolName', 'ts'])
  })

  it('an item\'s idx is its bucket\'s first stored idx, not the bucket\'s start', () => {
    const items = railItems([bucket(1, 0, { nMessage: 1 }, 5), bucket(1, 3, { nMessage: 1 }, 9)])
    expect(items.map((i) => i.idx)).toEqual([5, 105])
  })

  it('3 runs of 5,000 buckets give at most 2000 items, none spanning two runs, in order, each idx the first of its group', () => {
    const rows = [...run(1, 5000), ...run(2, 5000), ...run(3, 5000)]
    const items = railItems(rows)
    expect(items.length).toBeLessThanOrEqual(RAIL_MAX_ITEMS)
    expect(items.length).toBeGreaterThan(1000)
    // 15,000 buckets over (2000 - 3 runs) items: 8 buckets an item, never across a run.
    const G = Math.ceil(15000 / (RAIL_MAX_ITEMS - 3))
    expect(G).toBe(8)
    const expected: Array<[number, number]> = []
    for (const runId of [1, 2, 3]) {
      for (let b = 0; b < 5000; b += G) expected.push([runId, b * 32])
    }
    expect(items.map((i) => [i.runId, i.idx])).toEqual(expected)
    // In order: run ids never go back, and idx rises within a run.
    for (let i = 1; i < items.length; i++) {
      expect(items[i].runId >= items[i - 1].runId).toBe(true)
      if (items[i].runId === items[i - 1].runId) expect(items[i].idx).toBeGreaterThan(items[i - 1].idx)
    }
  })

  it('a group takes the first bucket\'s time and the largest summed kind', () => {
    // 3 buckets over 1 run, forced into one item by many other runs? Here one run, so one a bucket:
    // use many runs of many buckets so that a group holds several buckets of one run.
    const rows: RailBucketRow[] = []
    for (let r = 1; r <= 4; r++) for (let b = 0; b < 2000; b++) rows.push(bucket(r, b, r === 1 && b < 4 ? { nTool: b === 0 ? 5 : 1 } : { nMessage: 1 }))
    // 8000 buckets over (2000 - 4) items: 5 buckets an item (8000 / 1996 = 4.01).
    const items = railItems(rows)
    expect(items.length).toBeLessThanOrEqual(RAIL_MAX_ITEMS)
    const first = items[0]
    expect(first).toMatchObject({ runId: 1, idx: 0, ts: 1_100_000, kind: 'tool_call', role: '', toolName: null })
  })

  it('the kind is the largest summed count, ties in the order message, tool_call, sidechain, clear', () => {
    const one = (counts: Partial<RailBucketRow>) => railItems([bucket(1, 0, counts)])[0].kind
    expect(one({ nMessage: 3, nTool: 2 })).toBe('message')
    expect(one({ nMessage: 2, nTool: 3 })).toBe('tool_call')
    expect(one({ nMessage: 2, nTool: 2 })).toBe('message')
    expect(one({ nTool: 2, nSidechain: 2 })).toBe('tool_call')
    expect(one({ nSidechain: 2, nClear: 2 })).toBe('sidechain')
    expect(one({ nClear: 3, nSidechain: 2 })).toBe('clear')
    expect(one({ nMessage: 1, nTool: 1, nSidechain: 1, nClear: 1 })).toBe('message')
    // A bucket of no counted kind still reads as a message.
    expect(one({})).toBe('message')
  })

  it('2,500 runs of one bucket each give 2,500 items: no item spans two runs (the renderer\'s decimation caps the cells)', () => {
    const rows: RailBucketRow[] = []
    for (let r = 1; r <= 2500; r++) rows.push(bucket(r, 0))
    const items = railItems(rows)
    expect(items).toHaveLength(2500)
    expect(items.map((i) => i.runId)).toEqual(Array.from({ length: 2500 }, (_, i) => i + 1))
  })

  it('a scope of fewer buckets than the cap gives one item a bucket, the sparse buckets of a run kept as they are', () => {
    const rows = [bucket(1, 0), bucket(1, 2), bucket(1, 9), bucket(2, 0), bucket(2, 1)]
    expect(railItems(rows).map((i) => [i.runId, i.idx])).toEqual([[1, 0], [1, 64], [1, 288], [2, 0], [2, 32]])
  })
})
