/**
 * Claude Opus 5.6 and Claude Sonnet 5.6 (#841): each is an entry of its own
 * with its published price, the opus and sonnet choices mean them, every 5.5
 * name is still 5.5, and every Claude price in the list that is on the pricing
 * page is the published one.
 *
 * Prices are Anthropic's pricing page (platform.claude.com, "Model pricing"),
 * read 22 Dec 2026, in USD per million tokens: input, output, cache read,
 * 5-minute cache write.
 */
import { describe, it, expect } from 'vitest'
import baselineJson from '../../resources/model-registry.json'
import snapshotJson from '../../resources/claude-code-model-configuration.json'
import {
  buildModelPickerRows, evaluateModelCoverage, resolveModelInfo, resolvePickedModelId, type ModelRegistry,
} from '../../src/shared/model-registry'
import { shortModelName } from '../../src/renderer/providers/claude/cli-options'
import { getAllPricing, normalizeModelForPricing } from '../../src/main/tokenomics/tk-pricing'
import { parseClaudeUsageLine } from '../../src/main/providers/claude/figures'
import { registerProviderPackage } from '../../src/main/providers/core'
import { createClaudePackage } from '../../src/main/providers/claude'

registerProviderPackage(createClaudePackage())

const reg = baselineJson as unknown as ModelRegistry

const price = (input: number, output: number, cacheRead: number, cacheWrite: number) => ({ input, output, cacheRead, cacheWrite })

const NEW_MODELS = [
  ['claude-opus-5-6', 'Opus 5.6', price(4, 20, 0.2, 5)],
  ['claude-sonnet-5-6', 'Sonnet 5.6', price(2, 10, 0.1, 2.5)],
] as const
const FIVE_FIVE = [
  ['claude-opus-5-5', 'Opus 5.5', price(4, 20, 0.2, 5)],
  ['claude-sonnet-5-5', 'Sonnet 5.5', price(2, 10, 0.1, 2.5)],
] as const

/** Haiku 5.5 is priced by prompt length and the list holds one price: the one
 *  for a prompt up to 100,000 tokens. Opus 4.8 Fast is not on the page. */
const PUBLISHED: Record<string, ReturnType<typeof price>> = {
  'claude-fable-5-2': price(8, 40, 0.2, 10),
  'claude-fable-5-1': price(10, 50, 0.25, 12.5),
  'claude-fable-5': price(10, 50, 1, 12.5),
  'claude-opus-5-6': price(4, 20, 0.2, 5),
  'claude-opus-5-5': price(4, 20, 0.2, 5),
  'claude-opus-5': price(5, 25, 0.5, 6.25),
  'claude-opus-4-8': price(5, 25, 0.5, 6.25),
  'claude-opus-4-7': price(5, 25, 0.5, 6.25),
  'claude-opus-4-6': price(5, 25, 0.5, 6.25),
  'claude-opus-4-5': price(5, 25, 0.5, 6.25),
  'claude-sonnet-5-6': price(2, 10, 0.1, 2.5),
  'claude-sonnet-5-5': price(2, 10, 0.1, 2.5),
  'claude-sonnet-5': price(2, 10, 0.2, 2.5),
  'claude-sonnet-4-6': price(3, 15, 0.3, 3.75),
  'claude-sonnet-4-5': price(3, 15, 0.3, 3.75),
  'claude-haiku-5-5': price(0.1, 0.5, 0.01, 0.125),
  'claude-haiku-4-5': price(1, 5, 0.1, 1.25),
}

const dotted = (id: string): string => id.replace(/(\d)-(\d)/, '$1.$2')
/** The forms a model's id takes: Claude Code's own, then a partner
 *  platform's and a gateway's. */
const FORMS: [string, (id: string) => string][] = [
  ['its id', (id) => id],
  ['dated', (id) => `${id}-20270101`],
  ['with a context size', (id) => `${id}[1m]`],
  ['written with a dot', dotted],
  ['written with a dot, dated', (id) => `${dotted(id)}-20270101`],
  ['written with a dot, with a context size', (id) => `${dotted(id)}[1m]`],
  ['as Vertex writes it', (id) => `${id}@20270101`],
  ['as Bedrock writes it', (id) => `us.anthropic.${id}-v1:0`],
  ['behind a gateway\'s name', (id) => `anthropic/${dotted(id)}`],
]

// The model page lists it as retired on 30 November 2026.
describe('Sonnet 4.5 is retired (#844)', () => {
  it('is not offered for a new choice, and its name and price are read as before', () => {
    expect(buildModelPickerRows(reg).map((r) => r.value)).not.toContain('claude-sonnet-4-5')
    for (const name of ['claude-sonnet-4-5', 'claude-sonnet-4-5-20250929', 'claude-sonnet-4-5[1m]', 'us.anthropic.claude-sonnet-4-5-v1:0']) {
      expect(resolveModelInfo(reg, name), name).toMatchObject({ known: true, id: 'claude-sonnet-4-5', label: 'Sonnet 4.5', fallbackPricing: price(3, 15, 0.3, 3.75) })
    }
    expect(shortModelName('claude-sonnet-4-5', reg)).toBe('Sonnet 4.5')
  })
})

describe.each([...NEW_MODELS, ...FIVE_FIVE])('%s is its own entry (%s)', (id, label, published) => {
  it.each(FORMS)('%s', (_form, form) => {
    const name = form(id)
    expect(resolveModelInfo(reg, name), name).toMatchObject({ known: true, id, label, fallbackPricing: published })
  })
})

describe('the family choices mean the 5.6 models', () => {
  it.each([
    ['opus', 'claude-opus-5-6'],
    ['opus[1m]', 'claude-opus-5-6'],
    ['sonnet', 'claude-sonnet-5-6'],
    ['fable', 'claude-fable-5-2'],
    ['haiku', 'claude-haiku-5-5'],
  ])('%s is %s, by one entry only', (alias, id) => {
    expect(resolveModelInfo(reg, alias)).toMatchObject({ id, matchKind: 'alias' })
    expect(reg.models.filter((m) => m.aliases?.includes(alias)).map((m) => m.id)).toEqual([id])
  })

  it('the picker pins 5.6 above 5.5 in each family', () => {
    const pinned = buildModelPickerRows(reg).filter((r) => r.kind === 'pinned')
    for (const [family, top] of [['opus', ['Opus 5.6', 'Opus 5.5', 'Opus 5']], ['sonnet', ['Sonnet 5.6', 'Sonnet 5.5', 'Sonnet 5']]] as const) {
      expect(pinned.filter((r) => r.family === family).slice(0, 3).map((r) => r.label), family).toEqual(top)
    }
  })

  it('the two 5.6 entries are in the list shipped beside the registry, with no exemption', () => {
    const coverage = evaluateModelCoverage(reg, snapshotJson as never)
    expect(coverage.ok).toBe(true)
    for (const id of ['claude-opus-5-6', 'claude-sonnet-5-6']) {
      expect(coverage.covered.map((m) => m.id), id).toContain(id)
      expect(reg.models.find((m) => m.id === id)?.articleExempt, id).toBeUndefined()
    }
  })
})

// A running session reads the name Claude Code sends ("Opus 5.6"), which no
// id or alias matches: it must be shown as it is and placed on its own entry.
describe('a session that reports a display name', () => {
  it.each([
    ['Opus 5.6', 'claude-opus-5-6'],
    ['Sonnet 5.6', 'claude-sonnet-5-6'],
    ['Opus 5.6 (1M context)', 'claude-opus-5-6'],
    ['Opus 5.5', 'claude-opus-5-5'],
    ['Sonnet 5.5', 'claude-sonnet-5-5'],
  ])('%s is shown as sent and placed on %s', (name, id) => {
    expect(shortModelName(name, reg)).toBe(name)
    expect(resolvePickedModelId(reg, name)).toBe(id)
  })
})

describe('the published prices', () => {
  it('every Claude entry on the pricing page carries its price', () => {
    const carried = Object.fromEntries(Object.keys(PUBLISHED).map((id) => [id, reg.models.find((m) => m.id === id)?.fallbackPricing]))
    expect(carried).toEqual(PUBLISHED)
    // An entry added later is added to the table above, or named beside 4.8 Fast.
    expect(reg.models.filter((m) => m.id.startsWith('claude-') && !PUBLISHED[m.id]).map((m) => m.id)).toEqual(['claude-opus-4-8-fast'])
  })

  // With no live price list read, Tokenomics prices a turn from the same list.
  it('Tokenomics prices a turn at the published rate, dated or not, written with a dot or not', () => {
    const map = getAllPricing()
    const keys = Object.keys(map)
    const keyOf = (model: string): string => parseClaudeUsageLine(JSON.stringify({ type: 'assistant', timestamp: '2026-12-22T10:00:00Z', sessionId: 's', requestId: 'r',
      message: { id: 'm', model, usage: { input_tokens: 1, output_tokens: 1 } } }), keys)!.priceModel
    for (const [id] of [...NEW_MODELS, ...FIVE_FIVE]) {
      for (const name of [id, `${id}-20270101`, dotted(id), `${id}[1m]`]) {
        expect(keyOf(name), name).toBe(id)
        expect(normalizeModelForPricing(name, keys), name).toBe(id)
      }
    }
    for (const [id, published] of Object.entries(PUBLISHED)) expect(map[id], id).toEqual(published)
  })
})
