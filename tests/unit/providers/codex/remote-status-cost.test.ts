/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D33): the status line of a Codex tab on a machine carries a cost, as the local tail's does
 * (telemetry.ts mapTokenCountToStatusline): the conversation's token counts, which arrive from the machine, times this computer's own
 * price list for the model, by the one sum both use (pricing.ts computeCodexCostUsd). A model with no price, or a status with no
 * counts, gives none (the strip shows a dash), as locally. The counts are untrusted input from a machine and are read as they
 * are for the tokens: whole numbers only.
 */
import { describe, it, expect } from 'vitest'
import { codexRemoteStatusLine } from '../../../../src/main/providers/codex/remote-status'
import { computeCodexCostUsd } from '../../../../src/main/providers/codex/pricing'
import { mapTokenCountToStatusline } from '../../../../src/main/providers/codex/telemetry'

const NOW = Date.parse('2026-12-21T12:00:00Z')
const status = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  model: 'gpt-5.5', effort: 'high', window: 200_000,
  tokens: { input: 12_000, cached: 4_000, output: 3_000, reasoning: 1_000, total: 15_000 },
  last: { input: 9_000, output: 1_000 },
  ...over,
})

describe('D33: the cost of a Codex tab on a machine', () => {
  it('is the same sum the local tail makes, from the same counts', () => {
    const expected = computeCodexCostUsd('gpt-5.5', { inputTokens: 12_000, cachedInputTokens: 4_000, outputTokens: 3_000 })
    expect(expected, 'the price list has this model').not.toBeNull()
    expect(codexRemoteStatusLine(status(), NOW)?.costUsd).toBe(expected)
    const local = mapTokenCountToStatusline(
      { total_token_usage: { input_tokens: 12_000, cached_input_tokens: 4_000, output_tokens: 3_000, reasoning_output_tokens: 1_000, total_tokens: 15_000 }, last_token_usage: { input_tokens: 9_000, output_tokens: 1_000 } } as never,
      { model: 'gpt-5.5', reasoningEffort: 'high' } as never,
      'sid',
    )
    expect(codexRemoteStatusLine(status(), NOW)?.costUsd).toBe(local.costUsd)
  })

  it('a status with no cached count is priced as a count of none, as the sum does', () => {
    const expected = computeCodexCostUsd('gpt-5.5', { inputTokens: 600, cachedInputTokens: 0, outputTokens: 50 })
    expect(codexRemoteStatusLine(status({ tokens: { input: 600, output: 50, total: 650 } }), NOW)?.costUsd).toBe(expected)
  })

  it('a model with no price, no model, or no counts gives none; the rest of the line stays', () => {
    for (const over of [{ model: 'no-such-model-9' }, { model: undefined }, { model: 'x'.repeat(100) }, { tokens: undefined }, { tokens: { cached: 5, total: 5 } }, { tokens: { input: 5 } }]) {
      const line = codexRemoteStatusLine(status(over), NOW)
      expect(line, JSON.stringify(over)).not.toBeNull()
      expect(line, JSON.stringify(over)).not.toHaveProperty('costUsd')
    }
  })

  it('counts that are not whole numbers give none', () => {
    for (const tokens of [{ input: -1, cached: 0, output: 5 }, { input: 1.5, cached: 0, output: 5 }, { input: '12', cached: 0, output: 5 }, { input: Number.MAX_SAFE_INTEGER + 2, cached: 0, output: 5 }, { input: 10, cached: 'x', output: 5 }]) {
      expect(codexRemoteStatusLine(status({ tokens }), NOW), JSON.stringify(tokens)).not.toHaveProperty('costUsd')
    }
  })

  it('a cost is a finite number, never a negative one', () => {
    const c = codexRemoteStatusLine(status(), NOW)?.costUsd
    expect(Number.isFinite(c)).toBe(true)
    expect(c).toBeGreaterThan(0)
  })
})
