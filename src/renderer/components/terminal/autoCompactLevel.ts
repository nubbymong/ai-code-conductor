/**
 * The level at which Claude Code compacts a session's conversation on its own
 * (its auto-compact window), worked out from the session's status line
 * updates (planning #525).
 *
 * The status line names no such level. From Claude Code 2.1.336 its
 * context_window.used_percentage is the share of it: a whole percent,
 * round(tokens / level * 100), held to 0-100, where the tokens are the current
 * usage's input + cache creation + cache read (the inputTokens the app already
 * carries). Fable 5.2's level is 400k of its 1.0m window under an experiment,
 * and CLAUDE_CODE_AUTO_COMPACT_WINDOW sets one for any model (no higher than
 * its window). With auto-compact off, the share is of the window.
 *
 * So each update says where the level lies. With tokens above 0 and a share u
 * from 1 to 99, the level is from tokens * 100 / (u + 0.5) to
 * tokens * 100 / (u - 0.5): 257,958 tokens at 64 put it from 399,935 to
 * 406,233. A share of 100 gives only the top of that range,
 * tokens * 100 / 99.5, since every count from the level up shows as 100. A
 * share of 0, a share that is not a whole number, or no tokens, says nothing.
 *
 * A session keeps the overlap of its updates' ranges (its record's
 * autoCompactBounds), which narrows as its tokens grow. It starts again from
 * the newest update's range when the overlap comes out empty, when the window
 * or the model changes, and when the session restarts (a Restart clears the
 * record's bounds, useRestartSession).
 *
 * The level is the roundest value in the range: the one multiple of 100k in
 * it, else of 50k, of 10k, of 5k; when none of those is in it, the range is
 * less than 5k wide and the level is its middle, rounded to 1k. When the first
 * step that has a multiple in the range has two or more, the range is too
 * wide to name one (8,000 tokens at 2 fit both 400k and 500k), and there is
 * no level until a later update narrows it. A range with no lower end (shares
 * of 100 only) names none either, as any round value under its top would fit.
 *
 * And there is no level of the session's own when the range holds the full
 * window, or when the level comes to 98% of the window or more: the meter then
 * reads against the window, as before. That covers Claude Code with
 * auto-compact off and Claude Code 2.1.335 and older, whose share is of the
 * full window, and every status line whose share is the tokens over the
 * window, as the other provider's are (often not a whole number, and when one
 * is, its range holds the window).
 */
import type { StatuslineData } from '../../../shared/types'

/** Where a session's auto-compact level lies, from its updates so far. */
export interface AutoCompactBounds {
  /** The lowest level the updates allow, in tokens; 0 when only shares of 100 have come. */
  low: number
  /** The highest level the updates allow, in tokens. */
  high: number
  /** The window the updates were measured in: a new window starts again. */
  window: number
  /** The model the updates were for (its id, else its name): a new model starts again. */
  model?: string
}

/** The fields of a status line update the bounds are worked out from. */
export type AutoCompactUpdate = Pick<StatuslineData, 'contextUsedPercent' | 'contextWindowSize' | 'inputTokens' | 'model' | 'modelId'>

/** The roundness steps, roundest first, for the level in a range. */
const STEPS = [100_000, 50_000, 10_000, 5_000] as const

/** A level at this share of the window or above is the window's own. */
export const WINDOW_SHARE_OF_ITS_OWN = 0.98

/** The model an update names: its id where it sends one, else its name. */
function modelOf(update: AutoCompactUpdate): string | undefined {
  return update.modelId || update.model || undefined
}

/** The range one update puts the level in, or undefined when it says nothing. */
export function updateRange(update: AutoCompactUpdate): { low: number; high: number } | undefined {
  const tokens = update.inputTokens
  const window = update.contextWindowSize
  const u = update.contextUsedPercent
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) return undefined
  if (typeof window !== 'number' || !Number.isFinite(window) || window <= 0) return undefined
  if (typeof u !== 'number' || !Number.isInteger(u) || u < 1 || u > 100) return undefined
  if (u === 100) return { low: 0, high: (tokens * 100) / 99.5 }
  return { low: (tokens * 100) / (u + 0.5), high: (tokens * 100) / (u - 0.5) }
}

/**
 * A session's bounds once an update has come: the overlap of the bounds so far
 * and the update's range, or the update's range alone when the overlap is
 * empty or the update is for another window or model. An update that says
 * nothing keeps the bounds so far, unless it is for another window or model
 * (then there are none).
 */
export function nextAutoCompactBounds(prev: AutoCompactBounds | undefined, update: AutoCompactUpdate): AutoCompactBounds | undefined {
  const w = update.contextWindowSize
  const window = typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : undefined
  const model = modelOf(update)
  const range = updateRange(update)
  const changed = prev !== undefined && (
    (window !== undefined && window !== prev.window) ||
    (model !== undefined && prev.model !== undefined && model !== prev.model)
  )
  const base = changed ? undefined : prev
  if (range === undefined) return base
  // updateRange gives a range only for an update with a window.
  const fresh: AutoCompactBounds = { low: range.low, high: range.high, window: window!, model: model ?? base?.model }
  if (base === undefined) return fresh
  const low = Math.max(base.low, range.low)
  const high = Math.min(base.high, range.high)
  if (low > high) return fresh
  return { low, high, window: base.window, model: model ?? base.model }
}

/**
 * The auto-compact level the bounds name, in tokens, or undefined when they
 * name none: no bounds, no lower end, a range too wide to name one, a range
 * that holds the full window, or a level of 98% of the window or more.
 */
export function autoCompactLevel(bounds: AutoCompactBounds | undefined): number | undefined {
  if (bounds === undefined) return undefined
  const { low, high, window } = bounds
  if (!(low > 0) || !(high >= low) || !Number.isFinite(high)) return undefined
  if (low <= window && window <= high) return undefined
  let level: number | undefined
  for (const step of STEPS) {
    const first = Math.ceil(low / step)
    const last = Math.floor(high / step)
    if (last < first) continue
    if (last > first) return undefined
    level = first * step
    break
  }
  if (level === undefined) level = Math.round((low + high) / 2 / 1000) * 1000
  if (!(level > 0) || level >= window * WINDOW_SHARE_OF_ITS_OWN) return undefined
  return level
}
