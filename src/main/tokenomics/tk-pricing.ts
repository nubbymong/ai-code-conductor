/**
 * tk-pricing.ts — Unified pricing map for the tokenomics indexer.
 *
 * Tokenomics holds no harness's prices (HDEF39 PR 2): each registered package
 * prices its own models (`pricing`, ProviderPricingOperations), and this
 * module only fetches the shared LiteLLM list, hands every package its part,
 * keeps each package's saved copy for the day, and merges what the packages
 * price into one table. (Claude Code's prices are its registry's table with the
 * list's Claude part over it; Codex's are the list's OpenAI part over its
 * static table: each package's own, read here the one way.)
 *
 * Exports:
 *  - fetchModelPricing(): fetches/caches live pricing from LiteLLM
 *  - normalizeModelForPricing(model, keys): longest-prefix key match
 *  - getAllPricing(): every registered harness's prices, for the query-time cost CTE
 */

import * as fs from 'fs'
import * as https from 'https'
import * as path from 'path'
import { getConfigDir, ensureConfigDir } from '../config-manager'
import { forgetHardenedDir } from '../account-profiles'
import { logInfo } from '../debug-logger'
import { listProviderPackages } from '../providers/core'
import type { ProviderPricingOperations } from '../providers/core'
import { isFreshCopy } from './price-checks'
import { longestIdNameStartsWith } from '../../shared/model-registry'
import type { TkPricing } from './tk-types'

/** Every registered harness that prices its models, in the registry's order. */
function pricers(): Array<{ id: string; ops: ProviderPricingOperations }> {
  const out: Array<{ id: string; ops: ProviderPricingOperations }> = []
  for (const p of listProviderPackages()) if (p.pricing) out.push({ id: p.id, ops: p.pricing })
  return out
}

/** A saved copy's text when it was written within the TTL (and not in the
 *  future), else null. */
function freshCopy(file: string): string | null {
  const cachePath = path.join(getConfigDir(), file)
  if (!fs.existsSync(cachePath) || !isFreshCopy(fs.statSync(cachePath).mtimeMs, Date.now())) return null
  return fs.readFileSync(cachePath, 'utf-8')
}

function saveCopy(file: string, value: unknown): void {
  try {
    ensureConfigDir()
    fs.writeFileSync(path.join(getConfigDir(), file), JSON.stringify(value, null, 2))
  } catch {
    // The copy is best-effort, but a failed write into CONFIG still has the
    // folder's access list read again before the next write.
    forgetHardenedDir(getConfigDir())
  }
}

/** The fetch in flight, shared by every call made while it runs (the app
 *  asks at start from more than one place). */
let inFlight: Promise<void> | null = null

/** Fetch model pricing from LiteLLM's open pricing dataset (static JSON
 *  only). One request prices every harness (P3.8, row 28); calls made while
 *  one runs share it. */
export function fetchModelPricing(): Promise<void> {
  if (inFlight) return inFlight
  inFlight = fetchModelPricingOnce().finally(() => { inFlight = null })
  return inFlight
}

async function fetchModelPricingOnce(): Promise<void> {
  // Check disk caches first (24h TTL). Every harness's copy fresh: no
  // request. One missing or stale (a build before it was kept wrote none):
  // fetch, so every harness gets live prices too.
  const all = pricers()
  let fresh = 0
  for (const { id, ops } of all) {
    try {
      const text = freshCopy(ops.savedAs)
      if (text !== null) {
        const saved = ops.parseSaved(JSON.parse(text))
        ops.setLive(saved)
        logInfo(`[tokenomics] Loaded cached ${id} model pricing (${saved.size} models)`)
        fresh++
      }
    } catch { /* cache miss */ }
  }
  if (all.length > 0 && fresh === all.length) return

  let allModels: unknown
  try {
    const body: string = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'raw.githubusercontent.com',
        path: '/BerriAI/litellm/main/model_prices_and_context_window.json',
        method: 'GET',
        timeout: 10000
      }, (res) => {
        let d = ''
        res.on('data', (c: string) => { d += c })
        res.on('end', () => resolve(d))
      })
      req.on('error', reject)
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')) })
      req.end()
    })

    allModels = JSON.parse(body)
  } catch (err: any) {
    logInfo(`[tokenomics] Pricing fetch failed (using hardcoded): ${err?.message}`)
    return
  }

  // Each harness's part is read on its own: an entry one half cannot use
  // never costs the others their prices.
  for (const { id, ops } of all) {
    try {
      const part = ops.parseList(allModels)
      // A list holding none of a harness's models changes nothing for it,
      // unless it takes one (so the day's window holds and the list is not
      // fetched again on every call).
      if (part.size === 0 && !ops.takesEmptyList) continue
      ops.setLive(part)
      saveCopy(ops.savedAs, ops.serialize(part))
      logInfo(`[tokenomics] Fetched pricing for ${part.size} ${id} models`)
    } catch (err: any) {
      logInfo(`[tokenomics] ${id} pricing not read: ${err?.message}`)
    }
  }
}

// P4.11 review (P411-1): getPricing / getPricingWithSource, which nothing in
// the app called, are gone. Tokenomics prices a turn by the keys of
// getAllPricing() (tk-parse.ts toPriceModel: its own key, else the longest key
// it starts with), so a family whose members differ in price (Opus 5.5 and
// Sonnet 5.5 below the versions before them) prices each dated id as its own
// version.


// ── normalizeModelForPricing ──

/**
 * Maps a raw model name (possibly with a date suffix like `-20260101`) to the
 * longest matching canonical pricing key. Returns the raw model name unchanged
 * when no key matches. A key that stops inside a number does not match, and a
 * model written with a dot (claude-opus-5.5) is read with the dot as a hyphen
 * too (longestIdNameStartsWith, as in tk-parse.ts toPriceModel and the model
 * matcher).
 */
export function normalizeModelForPricing(model: string, keys: string[]): string {
  if (keys.includes(model)) return model
  return longestIdNameStartsWith(model, keys) || model
}

// ── getAllPricing — every harness's prices in one map ──

/**
 * Returns a complete Record<priceModelKey, TkPricing> merging every
 * registered harness's priced models, each at the price its package gives
 * (its live price over its table), mapped to TkPricing: a cached tier it has
 * not is the full input rate (MP11, as in the session strip) and a cache write
 * it does not bill is 0.
 *
 * A model one harness priced first is that harness's: another's entry of the
 * same name never replaces it (the registry's order).
 *
 * Used by the indexer worker to build a pricing CTE for query-time cost
 * computation without shipping the full session corpus to the renderer.
 */
export function getAllPricing(): Record<string, TkPricing> {
  const out: Record<string, TkPricing> = {}
  for (const { ops } of pricers()) {
    for (const key of ops.keys()) {
      if (Object.prototype.hasOwnProperty.call(out, key)) continue
      const p = ops.price(key)
      if (!p) continue
      out[key] = { input: p.inputPer1M, output: p.outputPer1M, cacheRead: ops.cachedInputPer1M(p), cacheWrite: p.cacheWritePer1M ?? 0 }
    }
  }
  return out
}
