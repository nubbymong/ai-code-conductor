/**
 * planning #525: Claude Code's auto-compact level, worked out from its status
 * line (src/renderer/components/terminal/autoCompactLevel.ts).
 *
 * Claude Code 2.1.336 sends context_window.used_percentage as
 * round(tokens / level * 100), held to 0-100 (its qms; see shareSent below),
 * and names the level nowhere. Each update puts the level in a range, a
 * session keeps the overlap of its updates' ranges, and the level is the
 * roundest value in it. There is no level of the session's own when the range
 * holds the full window or the level comes to 98% of the window or more:
 * Claude Code 2.1.335 and older, auto-compact off, and any status line whose
 * share is the tokens over the window.
 */
import { describe, it, expect } from 'vitest'
import {
  updateRange,
  nextAutoCompactBounds,
  autoCompactLevel,
  type AutoCompactUpdate,
} from '../../../src/renderer/components/terminal/autoCompactLevel'
import type { AutoCompactBounds } from '../../../src/shared/types'

/** The share Claude Code 2.1.336 sends for `tokens` against an auto-compact
 *  level (its qms: Math.round(o / r * 100), held to 0-100). Against the
 *  window, it is the share Claude Code 2.1.335 and older sent. */
function shareSent(tokens: number, level: number): number {
  return Math.min(100, Math.max(0, Math.round((tokens / level) * 100)))
}

const FABLE = 'claude-fable-5-2'
const WINDOW = 1_000_000

/** One status line update of a Fable 5.2 session whose level is `level`. */
function update(tokens: number, level: number, over: Partial<AutoCompactUpdate> = {}): AutoCompactUpdate {
  return { modelId: FABLE, model: 'Fable 5.2', contextWindowSize: WINDOW, inputTokens: tokens, contextUsedPercent: shareSent(tokens, level), ...over }
}

/** The bounds after each update in turn, from none. */
function run(updates: AutoCompactUpdate[], from?: AutoCompactBounds): Array<AutoCompactBounds | undefined> {
  const out: Array<AutoCompactBounds | undefined> = []
  let b = from
  for (const u of updates) { b = nextAutoCompactBounds(b, u); out.push(b) }
  return out
}

describe('one update puts the level in a range', () => {
  it("the owner's moment: 257,958 tokens at 64 put the level from about 399,935 to 406,233, and the level is 400k", () => {
    const u = update(257_958, 400_000)
    expect(u.contextUsedPercent).toBe(64)
    const r = updateRange(u)!
    expect(r.low).toBeCloseTo(399_934.88, 1)
    expect(r.high).toBeCloseTo(406_233.07, 1)
    const b = nextAutoCompactBounds(undefined, u)
    expect(b).toMatchObject({ window: WINDOW, model: FABLE })
    expect(autoCompactLevel(b)).toBe(400_000)
  })

  it('a share of 100 gives only the top of the range: alone it names no level', () => {
    const u = update(410_000, 400_000)
    expect(u.contextUsedPercent).toBe(100)
    const r = updateRange(u)!
    expect(r.low).toBe(0)
    expect(r.high).toBeCloseTo(412_060.3, 1)
    expect(autoCompactLevel(nextAutoCompactBounds(undefined, u))).toBeUndefined()
  })

  it('a share of 100 narrows the top of a range the session already has', () => {
    const [, after] = run([update(257_958, 400_000), update(400_500, 400_000)])
    expect(after!.low).toBeCloseTo(399_934.88, 1)
    expect(after!.high).toBeCloseTo(400_500 * 100 / 99.5, 6)
    expect(autoCompactLevel(after)).toBe(400_000)
    // Tokens past the level (Claude Code has not compacted yet) say 100 too,
    // and leave the range as it was.
    const [, , past] = run([update(257_958, 400_000), update(400_500, 400_000), update(420_000, 400_000)])
    expect(past).toEqual(after)
  })

  it('a share of 0, no tokens, or a share that is not a whole number says nothing', () => {
    const before = nextAutoCompactBounds(undefined, update(257_958, 400_000))
    const nothing: AutoCompactUpdate[] = [
      { modelId: FABLE, contextWindowSize: WINDOW, inputTokens: 1_500, contextUsedPercent: 0 },
      { modelId: FABLE, contextWindowSize: WINDOW, contextUsedPercent: 0 },
      { modelId: FABLE, contextWindowSize: WINDOW, inputTokens: 0, contextUsedPercent: 12 },
      { modelId: FABLE, contextWindowSize: WINDOW, inputTokens: 61_000, contextUsedPercent: 23.607 },
      { modelId: FABLE, contextWindowSize: WINDOW, inputTokens: 61_000 },
    ]
    for (const u of nothing) {
      expect(updateRange(u), JSON.stringify(u)).toBeUndefined()
      expect(nextAutoCompactBounds(undefined, u), JSON.stringify(u)).toBeUndefined()
      expect(nextAutoCompactBounds(before, u), JSON.stringify(u)).toBe(before)
    }
  })

  it('an update with no window says nothing, and keeps the range', () => {
    const before = nextAutoCompactBounds(undefined, update(257_958, 400_000))
    const u = { modelId: FABLE, inputTokens: 260_000, contextUsedPercent: 65 }
    expect(updateRange(u)).toBeUndefined()
    expect(nextAutoCompactBounds(before, u)).toBe(before)
  })
})

describe("a session's updates narrow the range", () => {
  it('a range too wide to name one level names none, until a later update narrows it to 400k', () => {
    const seq = [update(8_000, 400_000), update(30_000, 400_000), update(150_000, 400_000), update(257_958, 400_000)]
    expect(seq.map((u) => u.contextUsedPercent)).toEqual([2, 8, 38, 64])
    const bounds = run(seq)
    // 8,000 at 2: from 320k to 533k, which holds both 400k and 500k.
    expect(bounds[0]!.low).toBeCloseTo(320_000, 6)
    expect(bounds[0]!.high).toBeCloseTo(533_333.3, 1)
    expect(autoCompactLevel(bounds[0])).toBeUndefined()
    // Each update narrows it, and from the second the level is 400k.
    for (let i = 1; i < bounds.length; i++) {
      expect(bounds[i]!.low).toBeGreaterThanOrEqual(bounds[i - 1]!.low)
      expect(bounds[i]!.high).toBeLessThanOrEqual(bounds[i - 1]!.high)
      expect(bounds[i]!.low).toBeLessThanOrEqual(400_000)
      expect(bounds[i]!.high).toBeGreaterThanOrEqual(400_000)
      expect(autoCompactLevel(bounds[i]), `update ${i}`).toBe(400_000)
    }
    const last = bounds[bounds.length - 1]!
    expect(last.low).toBeCloseTo(399_934.88, 1)
    expect(last.high).toBeCloseTo(400_000, 6)
  })

  it('a level of 350k (CLAUDE_CODE_AUTO_COMPACT_WINDOW=350000) is found as 350k', () => {
    const seq = [update(20_000, 350_000), update(120_000, 350_000), update(300_000, 350_000)]
    expect(seq.map((u) => u.contextUsedPercent)).toEqual([6, 34, 86])
    for (const b of run(seq)) expect(autoCompactLevel(b)).toBe(350_000)
  })

  it('a round level a later update rules out gives way: 14,000 tokens at 4 fit 400k, 100,000 at 29 only 350k', () => {
    const seq = [update(14_000, 350_000), update(100_000, 350_000)]
    expect(seq.map((u) => u.contextUsedPercent)).toEqual([4, 29])
    const [first, second] = run(seq)
    expect(autoCompactLevel(first)).toBe(400_000)
    expect(second!.high).toBeLessThan(400_000)
    expect(autoCompactLevel(second)).toBe(350_000)
  })

  it('an update outside the range so far starts again from its own range: a level of 400k, then of 200k', () => {
    const [first, second] = run([update(257_958, 400_000), update(100_000, 200_000)])
    expect(autoCompactLevel(first)).toBe(400_000)
    expect(second).toEqual({ ...updateRange(update(100_000, 200_000))!, window: WINDOW, model: FABLE })
    expect(autoCompactLevel(second)).toBe(200_000)
  })

  it('another window starts again, even where the ranges overlap', () => {
    const first = nextAutoCompactBounds(undefined, update(257_958, 400_000))
    const u = update(300_000, 400_000, { contextWindowSize: 800_000 })
    const next = nextAutoCompactBounds(first, u)
    expect(next).toEqual({ ...updateRange(u)!, window: 800_000, model: FABLE })
    expect(next!.low).toBeLessThan(first!.low)
    // The same update in the same window narrows instead.
    expect(nextAutoCompactBounds(first, update(300_000, 400_000))!.low).toBe(first!.low)
  })

  it('another model starts again, even where the ranges overlap; an update that names no model is the same model', () => {
    const first = nextAutoCompactBounds(undefined, update(257_958, 400_000))
    const other = update(300_000, 400_000, { modelId: 'claude-opus-5-5', model: 'Opus 5.5' })
    expect(nextAutoCompactBounds(first, other)).toEqual({ ...updateRange(other)!, window: WINDOW, model: 'claude-opus-5-5' })
    const unnamed = update(300_000, 400_000, { modelId: undefined, model: undefined })
    expect(nextAutoCompactBounds(first, unnamed)).toMatchObject({ low: first!.low, model: FABLE })
    // Another model in an update that says nothing of the level: no range.
    expect(nextAutoCompactBounds(first, { modelId: 'claude-opus-5-5', contextWindowSize: WINDOW, contextUsedPercent: 0 })).toBeUndefined()
  })
})

describe('no level of its own', () => {
  it('Claude Code 2.1.335 and older (the share of the full window): its range holds the window, so no level, update after update', () => {
    const seq = [194_000, 257_958, 600_000, 995_000].map((t) => update(t, WINDOW))
    expect(seq.map((u) => u.contextUsedPercent)).toEqual([19, 26, 60, 100])
    for (const b of run(seq)) {
      expect(b!.low).toBeLessThanOrEqual(WINDOW)
      expect(b!.high).toBeGreaterThanOrEqual(WINDOW)
      expect(autoCompactLevel(b)).toBeUndefined()
    }
  })

  it('a share that is the tokens over the window and happens to be a whole number: its range holds the window', () => {
    // 64,600 of a 258,400 window is 25 exactly.
    const u: AutoCompactUpdate = { model: 'gpt-5.5', contextWindowSize: 258_400, inputTokens: 64_600, contextUsedPercent: (64_600 / 258_400) * 100 }
    expect(u.contextUsedPercent).toBe(25)
    const b = nextAutoCompactBounds(undefined, u)
    expect(b!.low).toBeLessThan(258_400)
    expect(b!.high).toBeGreaterThan(258_400)
    expect(autoCompactLevel(b)).toBeUndefined()
    // 12,920 of it is 5 exactly: a wide range that holds the window and also
    // a round value well under it (250k), which is still no level.
    const five: AutoCompactUpdate = { model: 'gpt-5.5', contextWindowSize: 258_400, inputTokens: 12_920, contextUsedPercent: (12_920 / 258_400) * 100 }
    expect(five.contextUsedPercent).toBe(5)
    const wide = nextAutoCompactBounds(undefined, five)!
    expect(wide.low).toBeLessThan(250_000)
    expect(wide.high).toBeGreaterThan(258_400)
    expect(autoCompactLevel(wide)).toBeUndefined()
  })

  it('a level of 98% of the window or more is the window\'s own', () => {
    expect(autoCompactLevel({ low: 979_000, high: 985_000, window: WINDOW })).toBeUndefined()
    expect(autoCompactLevel({ low: 974_000, high: 978_000, window: WINDOW })).toBe(975_000)
    // A level above the window (a range left from a larger one) is no level either.
    expect(autoCompactLevel({ low: 395_000, high: 405_000, window: 200_000 })).toBeUndefined()
  })

  it('no bounds, or no lower end, name no level', () => {
    expect(autoCompactLevel(undefined)).toBeUndefined()
    expect(autoCompactLevel({ low: 0, high: 166_000, window: 200_000 })).toBeUndefined()
  })
})

describe('the roundest value in the range', () => {
  it('a multiple of 100k, else 50k, else 10k, else 5k', () => {
    expect(autoCompactLevel({ low: 340_000, high: 410_000, window: WINDOW })).toBe(400_000)
    expect(autoCompactLevel({ low: 338_983, high: 350_877, window: WINDOW })).toBe(350_000)
    expect(autoCompactLevel({ low: 321_000, high: 329_000, window: WINDOW })).toBe(325_000)
    expect(autoCompactLevel({ low: 312_000, high: 318_000, window: WINDOW })).toBe(315_000)
    expect(autoCompactLevel({ low: 305_500, high: 314_000, window: WINDOW })).toBe(310_000)
  })

  it('two or more at the first step that has one: too wide to name one', () => {
    expect(autoCompactLevel({ low: 320_000, high: 533_000, window: WINDOW })).toBeUndefined()
    expect(autoCompactLevel({ low: 310_500, high: 339_000, window: WINDOW })).toBeUndefined()
  })

  it('a range less than 5k wide with no multiple of 5k in it: its middle, rounded to 1k', () => {
    expect(autoCompactLevel({ low: 62_100, high: 63_900, window: 200_000 })).toBe(63_000)
    expect(autoCompactLevel({ low: 60_100, high: 60_700, window: 200_000 })).toBe(60_000)
  })
})
