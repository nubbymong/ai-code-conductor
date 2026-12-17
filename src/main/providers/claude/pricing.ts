// Claude Code's model prices, for Tokenomics (HDEF39 PR 2: they were
// tokenomics/tk-pricing.ts's own). The package prices its models and offers
// them through its `pricing` operations; Tokenomics reads every registered
// harness's prices through the registry and holds none of them.
//
// A price is the model registry's fallback table (resources/model-registry.json,
// with the overlay's additions), over which the live prices of the shared
// LiteLLM list come once fetched. The list and its saved copy are untrusted
// network and local input: only a plain model id with finite, bounded,
// non-negative prices is taken (tokenomics/price-checks.ts, the checks every
// harness's prices pass).
import { checkedPer1M, isPlainPriceId, listPricePer1M, isPriceRecord } from '../../tokenomics/price-checks'
import { getRegistry } from '../../model-registry-service'
import type { ModelPrice, ProviderPricingOperations } from '../core'

/** A model's four rates per 1M tokens, as the saved copy has always held them. */
export interface ModelPricing {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** Registry-derived pricing (per 1M tokens), keyed by entry id. The model
 *  registry carries the fallback; overlay additions (a Sentinel-proposed
 *  entry) flow into Tokenomics without a code change. */
export function registryFallbackPricing(): Record<string, ModelPricing> {
  const out: Record<string, ModelPricing> = {}
  for (const m of getRegistry().models) {
    if (m.fallbackPricing) out[m.id] = m.fallbackPricing
  }
  return out
}

/**
 * The Claude models of a LiteLLM price list, per 1M tokens, read through the
 * checks both providers' prices pass (price-checks.ts). The rule is the one
 * the fetch always used: every key naming claude, one provider prefix
 * stripped, the first spelling kept, cache rates defaulting to a tenth and
 * five quarters of the input rate, and an entry with neither an input nor an
 * output price left out; valid entries price exactly as before. An entry that
 * is not a record, a price present but not a usable number, or an id that is
 * not plain text is left out.
 */
export function parseLiteLlmClaudePricing(all: unknown): Record<string, ModelPricing> {
  const pricing: Record<string, ModelPricing> = {}
  if (!isPriceRecord(all)) return pricing
  for (const key of Object.keys(all)) {
    if (!key.includes('claude')) continue
    const modelName = key.replace(/^[^/]+\//, '') // strip provider prefix
    if (!isPlainPriceId(modelName) || Object.prototype.hasOwnProperty.call(pricing, modelName)) continue
    const val = all[key]
    if (!isPriceRecord(val)) continue
    const inp = listPricePer1M(val.input_cost_per_token)
    const out = listPricePer1M(val.output_cost_per_token)
    const cr = listPricePer1M(val.cache_read_input_token_cost)
    const cw = listPricePer1M(val.cache_creation_input_token_cost)
    if (inp === null || out === null || cr === null || cw === null) continue
    const input = inp ?? 0
    const output = out ?? 0
    if (input > 0 || output > 0) {
      pricing[modelName] = { input, output, cacheRead: cr || input * 0.1, cacheWrite: cw || input * 1.25 }
    }
  }
  return pricing
}

/** The saved Claude prices read back through the same checks: an entry that
 *  is not four usable prices, has neither an input nor an output price, or
 *  whose id is not plain text is dropped. */
export function parseCachedClaudePricing(saved: unknown): Record<string, ModelPricing> {
  const out: Record<string, ModelPricing> = {}
  if (!isPriceRecord(saved)) return out
  for (const id of Object.keys(saved)) {
    const p = saved[id]
    if (!isPlainPriceId(id) || !isPriceRecord(p)) continue
    const input = checkedPer1M(p.input)
    const output = checkedPer1M(p.output)
    const cacheRead = checkedPer1M(p.cacheRead)
    const cacheWrite = checkedPer1M(p.cacheWrite)
    if (input === null || output === null || cacheRead === null || cacheWrite === null) continue
    if (input === 0 && output === 0) continue
    out[id] = { input, output, cacheRead, cacheWrite }
  }
  return out
}

const toPrice = (p: ModelPricing): ModelPrice => ({ inputPer1M: p.input, cachedInputPer1M: p.cacheRead, outputPer1M: p.output, cacheWritePer1M: p.cacheWrite })
const toPricing = (p: ModelPrice): ModelPricing => ({ input: p.inputPer1M, output: p.outputPer1M, cacheRead: p.cachedInputPer1M ?? p.inputPer1M, cacheWrite: p.cacheWritePer1M ?? 0 })
const mapOf = (rec: Record<string, ModelPricing>): Map<string, ModelPrice> => new Map(Object.entries(rec).map(([id, p]) => [id, toPrice(p)]))

/** The live prices (the fetched list's, or the saved copy's): over the registry's table. */
let live: ReadonlyMap<string, ModelPrice> = new Map()

/** Claude Code's prices as the package offers them (ProviderPricingOperations). */
export const CLAUDE_PRICING: ProviderPricingOperations = {
  // The file the live prices are saved in beside the other harnesses' (the name it has always had).
  savedAs: 'model-pricing.json',
  keys: () => [...new Set([...Object.keys(registryFallbackPricing()), ...live.keys()])],
  price: (model) => {
    if (typeof model !== 'string') return null
    const fromLive = live.get(model)
    if (fromLive) return fromLive
    const table = registryFallbackPricing()
    return Object.prototype.hasOwnProperty.call(table, model) ? toPrice(table[model]) : null
  },
  // A cache read is priced at the rate the list or the table gave, else the input rate.
  cachedInputPer1M: (p) => p.cachedInputPer1M ?? p.inputPer1M,
  parseList: (all) => mapOf(parseLiteLlmClaudePricing(all)),
  parseSaved: (saved) => mapOf(parseCachedClaudePricing(saved)),
  serialize: (map) => Object.fromEntries([...map].map(([id, p]) => [id, toPricing(p)])),
  setLive: (map) => { live = new Map(map ?? []) },
}
