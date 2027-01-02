// @vitest-environment node
//
// HDEF39 PR 2 (the harness definition's tokenomics item): Claude's price table
// leaves tokenomics/tk-pricing.ts for the Claude package's `pricing`
// operations, and tk-pricing reads EVERY registered harness's prices from the
// registry: no provider's name is in it, and a made-up third harness's prices
// reach the merged table the same way. The numbers do not change: what the
// package prices and saves is what tk-pricing priced and saved before.
//
// No request is made and nothing is written: the operations are pure, and
// getAllPricing reads memory only.
import { describe, it, expect, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createClaudePackage } from '../../../../src/main/providers/claude'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../../src/shared/providers'
import { registerProviderPackage, _resetProviderRegistryForTest } from '../../../../src/main/providers/core'
import type { ProviderPackage, ProviderPricingOperations } from '../../../../src/main/providers/core'
import { getAllPricing } from '../../../../src/main/tokenomics/tk-pricing'
import { getRegistry } from '../../../../src/main/model-registry-service'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Cap = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
/** The second harness's package, as its own entry point makes it (named by its id, never by its word). */
const secondPackage = async (): Promise<ProviderPackage> => {
  const mod = (await import(/* @vite-ignore */ `../../../../src/main/providers/${SECOND}`)) as Record<string, () => ProviderPackage>
  return mod[`create${Cap}Package`]()
}

const per = (usdPer1M: number) => usdPer1M / 1e6
const claude = (i: number, o: number, extra: Record<string, unknown> = {}) => ({ input_cost_per_token: per(i), output_cost_per_token: per(o), litellm_provider: 'anthropic', mode: 'chat', ...extra })

const LIST: Record<string, unknown> = {
  'claude-opus-5': claude(5, 25, { cache_read_input_token_cost: per(0.5), cache_creation_input_token_cost: per(6.25) }),
  'anthropic/claude-sonnet-5': claude(3, 15),
  'claude-haiku-4-5-20251001': claude(1, 5, { cache_read_input_token_cost: 0 }),
  'claude-free-tier': claude(0, 0),
  'gpt-6-astra': { input_cost_per_token: per(10), output_cost_per_token: per(60), litellm_provider: 'openai', mode: 'chat' },
}

const claudeOps = (): ProviderPricingOperations => {
  const ops = createClaudePackage().pricing
  if (!ops) throw new Error('the Claude package declares no pricing')
  return ops
}

/** The registry's own fallback prices, by id: the table the package falls back to. */
const registryTable = () => Object.fromEntries(getRegistry().models.filter((m) => m.fallbackPricing).map((m) => [m.id, m.fallbackPricing!]))

beforeEach(() => { _resetProviderRegistryForTest() })

describe('the Claude package prices its own models', () => {
  it('names the saved copy it keeps beside the other harnesses\' (the file it always had)', () => {
    expect(claudeOps().savedAs).toBe('model-pricing.json')
  })

  it('prices every registry model at the registry\'s fallback numbers, with its cache rates', () => {
    const ops = claudeOps()
    const table = registryTable()
    expect(ops.keys().sort()).toEqual(Object.keys(table).sort())
    for (const [id, p] of Object.entries(table)) {
      const price = ops.price(id)
      expect(price, id).toMatchObject({ inputPer1M: p.input, outputPer1M: p.output, cachedInputPer1M: p.cacheRead, cacheWritePer1M: p.cacheWrite })
      expect(ops.cachedInputPer1M(price!)).toBe(p.cacheRead)
    }
    expect(ops.price('no-such-model')).toBeNull()
  })

  it('prices each model offered only where served, from the rows built into the app', () => {
    const ops = claudeOps()
    for (const [id, input, output, read, write] of [['claude-mythos-5-2', 8, 40, 0.2, 10], ['claude-mythos-5-1', 10, 50, 0.25, 12.5], ['claude-mythos-5', 10, 50, 1, 12.5]] as const) {
      expect(ops.price(id), id).toMatchObject({ inputPer1M: input, outputPer1M: output, cachedInputPer1M: read, cacheWritePer1M: write })
    }
  })

  it('reads the list\'s Claude models through the shared checks, as tk-pricing did: cache rates default to a tenth and five quarters of input', () => {
    const parsed = claudeOps().parseList(LIST)
    expect([...parsed.keys()].sort()).toEqual(['claude-haiku-4-5-20251001', 'claude-opus-5', 'claude-sonnet-5'])
    expect(parsed.get('claude-opus-5')).toMatchObject({ inputPer1M: 5, outputPer1M: 25, cachedInputPer1M: 0.5, cacheWritePer1M: 6.25 })
    expect(parsed.get('claude-sonnet-5')).toMatchObject({ inputPer1M: 3, outputPer1M: 15, cacheWritePer1M: 3.75 })
    expect(parsed.get('claude-sonnet-5')!.cachedInputPer1M).toBeCloseTo(0.3, 10)
    // A zero cache rate is no rate: the default stands (the fetch's rule since it began).
    expect(parsed.get('claude-haiku-4-5-20251001')).toMatchObject({ cachedInputPer1M: 0.1, cacheWritePer1M: 1.25 })
  })

  it('saves the live part in the shape the saved copy always had, and reads it back through the same checks', () => {
    const ops = claudeOps()
    const saved = ops.serialize(ops.parseList(LIST))
    expect(saved).toMatchObject({ 'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } })
    expect(Object.keys(saved as object).sort()).toEqual(['claude-haiku-4-5-20251001', 'claude-opus-5', 'claude-sonnet-5'])
    expect([...ops.parseSaved(saved).entries()]).toEqual([...ops.parseList(LIST).entries()])
    for (const junk of [null, 'x', 42, []]) expect(ops.parseSaved(junk).size).toBe(0)
    expect(ops.parseSaved({ 'claude-x': { input: 'x', output: 1, cacheRead: 0, cacheWrite: 0 }, 'claude-zero': { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }).size).toBe(0)
  })

  it('the live list prices over the table until it is cleared, and an empty list is no list', () => {
    const ops = claudeOps()
    const before = ops.price('claude-opus-5')
    ops.setLive(new Map([['claude-opus-5', { inputPer1M: 99, cachedInputPer1M: 9, outputPer1M: 199, cacheWritePer1M: 120 }], ['claude-new-one', { inputPer1M: 1, cachedInputPer1M: 0.1, outputPer1M: 2, cacheWritePer1M: 1.25 }]]))
    expect(ops.price('claude-opus-5')).toMatchObject({ inputPer1M: 99, cacheWritePer1M: 120 })
    expect(ops.keys()).toContain('claude-new-one')
    ops.setLive(null)
    expect(ops.price('claude-opus-5')).toEqual(before)
    expect(ops.keys()).not.toContain('claude-new-one')
  })
})

describe('tokenomics reads every registered harness\'s prices from the registry', () => {
  const third = (): ProviderPricingOperations => ({
    savedAs: 'third-pricing.json',
    keys: () => ['third-model', 'claude-opus-5'],
    price: (m) => (m === 'third-model' ? { inputPer1M: 7, cachedInputPer1M: null, outputPer1M: 14 } : m === 'claude-opus-5' ? { inputPer1M: 1, cachedInputPer1M: 1, outputPer1M: 1 } : null),
    cachedInputPer1M: (p) => p.cachedInputPer1M ?? p.inputPer1M,
    parseList: () => new Map(),
    parseSaved: () => new Map(),
    serialize: () => ({}),
    setLive: () => {},
  })

  it('with Claude registered, the merged table holds its registry prices exactly as before: four rates, the cache write too', () => {
    registerProviderPackage(createClaudePackage())
    const all = getAllPricing()
    for (const [id, p] of Object.entries(registryTable())) expect(all[id], id).toEqual({ input: p.input, output: p.output, cacheRead: p.cacheRead, cacheWrite: p.cacheWrite })
  })

  it('a harness registered after Claude adds its models at its own rates (no cached tier is the full input rate, no cache write is none), and never replaces Claude\'s', async () => {
    registerProviderPackage(createClaudePackage())
    const real = await secondPackage()
    registerProviderPackage({ ...real, pricing: third() } as ProviderPackage)
    const all = getAllPricing()
    expect(all['third-model']).toEqual({ input: 7, output: 14, cacheRead: 7, cacheWrite: 0 })
    const claudeOpus = registryTable()['claude-opus-5']
    if (claudeOpus) expect(all['claude-opus-5']).toEqual({ input: claudeOpus.input, output: claudeOpus.output, cacheRead: claudeOpus.cacheRead, cacheWrite: claudeOpus.cacheWrite })
  })

  it('with no harness registered the table is empty, and tk-pricing names no harness', () => {
    expect(getAllPricing()).toEqual({})
    const text = fs.readFileSync(path.resolve(__dirname, '../../../../src/main/tokenomics/tk-pricing.ts'), 'utf8')
    for (const id of PROVIDER_IDS) expect(text).not.toMatch(new RegExp(`['"\`]${id}['"\`]`, 'i'))
    expect(text).not.toMatch(/tryGetProviderPackage/)
    expect(text).not.toMatch(/model-pricing\.json/)
    expect(text).not.toMatch(/\bgetRegistry\b/)
  })
})
