// 2.1.3-beta.44: one function decides what a menu offers for an account
// (registryForAccount). A model marked "only where served" is offered only to
// an account the app knows is served it; an account's own whole list takes away
// the models it lacks; names, levels and prices are the same for every account.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve, relative, sep } from 'node:path'
import bundledJson from '../../resources/model-registry.json'
import servedJson from '../../resources/model-registry-where-served.json'
import {
  registryForAccount, withServedRows, whereServedModelOf, buildModelPickerRows, resolveModelInfo, type ModelRegistry, type ServedModels, type ServedRows,
} from '../../src/shared/model-registry'
import { mergeModelData } from '../../src/main/model-registry-data'
import { claudeReviewModels, codexReviewModels } from '../../src/main/review-request'

const bundled = bundledJson as unknown as ModelRegistry
const served = servedJson as unknown as ServedRows
const registry = withServedRows(bundled, served)
const IDS = served.models.map((m) => m.id)
const listOf = (provider: ServedModels['provider'], ids: readonly string[], whole: boolean): ServedModels => ({ provider, ids, whole })
const offered = (r: ModelRegistry, p: 'claude' | 'codex' = 'claude') => buildModelPickerRows(r, p).map((x) => x.value)
const info = (r: ModelRegistry, id: string) => {
  const { label, efforts, fallbackPricing, colors, family } = resolveModelInfo(r, id)
  return { label, efforts, fallbackPricing, colors, family }
}

describe('registryForAccount', () => {
  it('an account with no list sees today\'s menu, and so does one served none of the marked models', () => {
    for (const list of [null, undefined, listOf('claude', [], false), listOf('claude', ['claude-opus-5-6'], false)]) {
      expect(offered(registryForAccount(registry, list))).toEqual(offered(bundled))
    }
    expect(claudeReviewModels(registry)).toEqual(claudeReviewModels(bundled))
  })

  it('an account served a marked model is offered it, by its short name, and nothing else changes', () => {
    const r = registryForAccount(registry, listOf('claude', [IDS[0]], false))
    expect(offered(r).filter((v) => !offered(bundled).includes(v))).toEqual([IDS[0]])
    expect(buildModelPickerRows(r).find((x) => x.value === IDS[0])?.label).toBe(served.models[0].label)
    expect(claudeReviewModels(r)).toContain(IDS[0])
  })

  it('names, levels, colours and prices are the same for every account, and a session on a marked model reads right without it', () => {
    const lists = [null, listOf('claude', IDS, false), listOf('codex', ['gpt-5.5'], true)]
    for (const id of [...IDS, 'claude-opus-5-6', `${IDS[0]}[1m]`]) {
      const all = lists.map((l) => info(registryForAccount(registry, l), id))
      expect(all[1]).toEqual(all[0])
      expect(all[2]).toEqual(all[0])
    }
    expect(info(registry, `${IDS[0]}[1m]`).label).toBe(served.models[0].label)
  })

  it('a whole list takes away the listed family\'s models it lacks, and no other family\'s', () => {
    const codex = offered(registry, 'codex')
    expect(codex.length).toBeGreaterThan(1)
    const r = registryForAccount(registry, listOf('codex', [codex[1]], true))
    expect(offered(r, 'codex')).toEqual([codex[1]])
    expect(codexReviewModels(r)).toEqual([codex[1]])
    expect(offered(r)).toEqual(offered(bundled))
    // A list of what was only seen to run takes nothing away.
    expect(offered(registryForAccount(registry, listOf('codex', [codex[1]], false)), 'codex')).toEqual(codex)
  })

  it('a whole list with none of the models the registry knows offers none of that program\'s', () => {
    const r = registryForAccount(registry, listOf('codex', ['gpt-z'], true))
    expect(offered(r, 'codex')).toEqual([])
    expect(codexReviewModels(r)).toEqual([])
    expect(offered(r)).toEqual(offered(bundled))
    // Another program's whole list says nothing of this one's.
    expect(offered(registryForAccount(registry, listOf('claude', ['gpt-z'], true)), 'codex')).toEqual(offered(registry, 'codex'))
  })

  it('a model list read between releases does not take the mark or the models away', () => {
    const fetched = JSON.parse(JSON.stringify(bundled)) as ModelRegistry
    fetched.models = fetched.models.slice(0, 3)
    const r = withServedRows(mergeModelData(bundled, fetched, '2026-12-25'), served)
    expect(offered(r)).not.toContain(IDS[0])
    expect(offered(registryForAccount(r, listOf('claude', [IDS[0]], false)))).toContain(IDS[0])
  })

  it('a registry that already holds a marked id keeps one row of it, its own', () => {
    const { onlyWhereServed: _mark, ...row } = served.models[0]
    void _mark
    const r = withServedRows({ ...bundled, models: [...bundled.models, { ...row, label: 'Held' }] }, served)
    expect(r.models.filter((m) => m.id === IDS[0]).map((m) => [m.label, m.onlyWhereServed])).toEqual([['Held', undefined]])
  })

  it('which marked model a name is: its id, also with a suffix; nothing for another model', () => {
    expect(whereServedModelOf(registry, `${IDS[1]}[1m]`)).toBe(IDS[1])
    expect(whereServedModelOf(registry, `${IDS[2]}-20261001`)).toBe(IDS[2])
    // A name a pattern would place on one of the rows is not that row's model.
    for (const other of ['claude-mythos-preview', 'Mythos Preview', 'claude-mythos-6', 'claude-mythos-5-3']) expect(whereServedModelOf(registry, other), other).toBeNull()
    expect(whereServedModelOf(registry, 'claude-opus-5-6')).toBeNull()
    expect(whereServedModelOf(registry, 'something-else')).toBeNull()
    expect(whereServedModelOf(registry, '')).toBeNull()
  })

  it('a marked row with a price names the page and the day it was read', () => {
    const priced = served.models.filter((m) => m.fallbackPricing)
    expect(priced.map((m) => m.id)).toEqual(IDS)
    for (const m of priced) {
      const source = (m as { priceSource?: { page?: unknown; read?: unknown } }).priceSource
      expect(source?.page, m.id).toBe('https://platform.claude.com/docs/en/about-claude/pricing')
      expect(source?.read, m.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('the marked rows are kept beside the article copy on purpose, and have a colour in both themes', () => {
    for (const m of served.models) expect([m.onlyWhereServed, m.articleExempt]).toEqual([true, true])
    const css = readFileSync(resolve(__dirname, '../../src/renderer/styles.css'), 'utf8')
    expect(css.match(/--chart-mythos:\s*#[0-9a-f]{6};/g)).toHaveLength(2)
    // Read on each theme's page at least as well as the faintest of the other families' colours.
    const hexes = (name: string) => [...css.matchAll(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'g'))].map((m) => m[1])
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const contrast = (x: string, y: string) => (Math.max(light(x), light(y)) + 0.05) / (Math.min(light(x), light(y)) + 0.05)
    const pages = hexes('color-base')
    expect(pages).toHaveLength(2)
    for (const theme of [0, 1]) {
      const others = ['opus', 'fable', 'sonnet', 'codex', 'other'].map((n) => contrast(hexes(`chart-${n}`)[theme], pages[theme]))
      expect(contrast(hexes('chart-mythos')[theme], pages[theme]), String(theme)).toBeGreaterThanOrEqual(Math.min(...others))
    }
  })

  it('no code names the family: the mark is a field of the list (the words the app shows are not code)', () => {
    const src = resolve(__dirname, '../../src')
    const found: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(dir, e.name))
        else if (/\.(ts|tsx)$/.test(e.name) && /mythos/i.test(readFileSync(join(dir, e.name), 'utf8'))) found.push(relative(src, join(dir, e.name)).split(sep).join('/'))
      }
    }
    walk(src)
    // The one place that knew the family before this: the article reader's "not offered to everyone".
    expect(found.filter((f) => f !== 'shared/app-knowledge.ts' && f !== 'renderer/changelog.ts')).toEqual(['main/sentinel/sentinel-model-article.ts'])
  })
})
