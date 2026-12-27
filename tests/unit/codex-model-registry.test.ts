// P3.8 (rows 39, 40): the Codex model catalogue comes from the model registry,
// as Claude's does, and each Codex model offers its own effort levels.
//
// The Codex rows are the list-visible models of the supported Codex CLI's own
// catalogue (the models catalogue bundled in the 0.153.4 binary, read as bytes,
// and in 0.155.1, 0.156.1, 0.157.1, 0.170.0, 0.171.0, 0.172.0 and 0.177.1; resources/codex-model-catalogue.json),
// with each model's supported reasoning levels. gpt-6-sol and gpt-6-luna come
// from 0.156.1 on; 0.170.0 lists four more, first, and so do 0.171.0, 0.172.0,
// 0.177.1 and 0.180.0, the newest Codex the app calls supported (CODEX_MAX_TESTED_VERSION). Claude's pickers never
// show a Codex row, and Codex's never a Claude one.
import { describe, it, expect } from 'vitest'
import {
  buildModelPickerRows,
  buildEffortRows,
  codexEffortRuns,
  resolveModelInfo,
  groupPickerRows,
  familyProvider,
  effortLevelsFor,
  mergeRegistry,
  evaluateCodexModelCoverage,
  isCodexModelId,
  codexModelLabel,
  codexModelShown,
  type ModelRegistry,
  type ExpectedModelSet,
  type OverlayModelEntry,
} from '../../src/shared/model-registry'
import { CODEX_MIN_SUPPORTED_VERSION, CODEX_MAX_TESTED_VERSION } from '../../src/main/providers/codex/cli-contract'
import baselineJson from '../../resources/model-registry.json'
import catalogueJson from '../../resources/codex-model-catalogue.json'

const reg = baselineJson as unknown as ModelRegistry
const catalogue = catalogueJson as unknown as ExpectedModelSet

const CODEX_IDS = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.2']

/** The four models Codex 0.170.0 adds, in its order, with its labels. */
const NEW_IN_0170 = [['gpt-6.2-sol', 'GPT-6.2-Sol'], ['gpt-6.2-astra', 'GPT-6.2-Astra'], ['gpt-6.1-terra', 'GPT-6.1 Terra'], ['gpt-6.1-sol', 'GPT-6.1-Sol']]

describe('Codex model catalogue from the registry (row 39)', () => {
  it('offers the list-visible models of the Codex CLI catalogue, in its order, under one Codex group', () => {
    const rows = buildModelPickerRows(reg, 'codex')
    expect(rows.map((r) => r.value)).toEqual(CODEX_IDS)
    expect(rows.every((r) => r.kind === 'pinned' && r.family === 'codex')).toBe(true)
    expect(groupPickerRows(rows).map((g) => g.title)).toEqual(['Codex'])
    expect(rows.find((r) => r.value === 'gpt-6-astra')!.label).toBe('GPT-6-Astra')
  })

  it('never offers the codex-family matcher, a Claude alias or a Claude model to Codex', () => {
    const values = buildModelPickerRows(reg, 'codex').map((r) => r.value)
    expect(values).not.toContain('codex-family')
    expect(values.some((v) => v.startsWith('claude-') || ['opus', 'sonnet', 'haiku', 'fable', 'opus[1m]'].includes(v))).toBe(false)
  })

  it("never offers a Codex model in Claude's picker", () => {
    const values = buildModelPickerRows(reg).map((r) => r.value)
    for (const id of CODEX_IDS) expect(values).not.toContain(id)
    expect(buildModelPickerRows(reg, 'claude').map((r) => r.value)).toEqual(values)
  })

  it('places the codex family with Codex and every other family with Claude', () => {
    expect(familyProvider('codex')).toBe('codex')
    for (const f of ['opus', 'sonnet', 'haiku', 'fable', 'gpt', undefined, null]) expect(familyProvider(f)).toBe('claude')
  })

  it('a registry overlay cannot move a Codex model into the Claude picker by redefining the codex family', () => {
    const merged = mergeRegistry(reg, { families: { codex: { label: 'codex', color: '#fff' } } })
    expect(buildModelPickerRows(merged).map((r) => r.value)).not.toContain('gpt-5.5')
    expect(buildModelPickerRows(merged, 'codex').map((r) => r.value)).toEqual(CODEX_IDS)
  })

  it('a Codex model added by an overlay reaches the Codex picker with no code change', () => {
    const added: OverlayModelEntry = {
      id: 'gpt-6-nova', patterns: [], family: 'codex', label: 'GPT-6-Nova', efforts: ['low', 'medium'],
      provenance: { addedBy: 'user', date: '2026-09-29' },
    }
    const merged = mergeRegistry(reg, { models: [added] })
    expect(buildModelPickerRows(merged, 'codex').map((r) => r.value)).toContain('gpt-6-nova')
    expect(buildModelPickerRows(merged).map((r) => r.value)).not.toContain('gpt-6-nova')
  })

  // P3.8 round 1 (R1): the Codex picker offers only ids a launch takes, and
  // which provider a shipped model belongs to is the code's, not an overlay's.
  it('never offers a Codex id the launch would refuse', () => {
    const bad = ['gpt 7', '-c', 'g'.repeat(65), 'gpt-7\r\n', 'gpt-7\u202etxt', 'a/../../x ']
    const merged = mergeRegistry(reg, { models: bad.map((id) => ({ id, patterns: [], family: 'codex', label: id, provenance: { addedBy: 'user' as const, date: '2026-09-29' } })) })
    const offered = buildModelPickerRows(merged, 'codex').map((r) => r.value)
    for (const id of bad) expect(offered, JSON.stringify(id)).not.toContain(id)
    expect(offered).toEqual(CODEX_IDS)
    expect(isCodexModelId('gpt-5.5')).toBe(true)
    for (const id of bad) expect(isCodexModelId(id), JSON.stringify(id)).toBe(false)
  })

  it('an overlay cannot move a shipped Codex model into a Claude family, nor a shipped Claude model into the codex family', () => {
    const prov = { addedBy: 'user' as const, date: '2026-09-29' }
    const toClaude = mergeRegistry(reg, { models: [{ id: 'gpt-5.5', patterns: [], family: 'opus', label: 'GPT-5.5', provenance: prov }] })
    expect(buildModelPickerRows(toClaude).map((r) => r.value)).not.toContain('gpt-5.5')
    expect(buildModelPickerRows(toClaude, 'codex').map((r) => r.value)).toContain('gpt-5.5')
    const opus = reg.models.find((m) => m.id === 'claude-opus-5')!
    const toCodex = mergeRegistry(reg, { models: [{ ...opus, family: 'codex', provenance: prov }] })
    expect(buildModelPickerRows(toCodex).map((r) => r.value)).toEqual(buildModelPickerRows(reg).map((r) => r.value))
    expect(buildModelPickerRows(toCodex, 'codex').map((r) => r.value)).toEqual(CODEX_IDS)
    // The same provider is still the overlay's to change (a Sentinel or user edit of a shipped model).
    const relabelled = mergeRegistry(reg, { models: [{ id: 'gpt-5.5', patterns: [], family: 'codex', label: 'GPT-5.5 (edited)', provenance: prov }] })
    expect(buildModelPickerRows(relabelled, 'codex').find((r) => r.value === 'gpt-5.5')!.label).toBe('GPT-5.5 (edited)')
  })

  it('covers the shipped Codex catalogue snapshot exactly', () => {
    const r = evaluateCodexModelCoverage(reg, catalogue)
    expect(r.ok).toBe(true)
    expect(r.missing).toEqual([])
    expect(r.extra).toEqual([])
    expect(catalogue.models.map((m) => m.id)).toEqual(CODEX_IDS)
  })

  // S18 (2026-10-12): CODEX_MAX_TESTED_VERSION reached 0.156.1 while this list
  // still stopped at 0.155.1, so the picker lacked two models a supported Codex
  // lists. The list must be read from the oldest and the newest supported CLI.
  it('is read from the oldest and the newest Codex the app supports, and names the two 0.156.1 models', () => {
    const cat = catalogueJson as unknown as { cliVersions: string[]; models: Array<{ id: string; label: string; cliVersions?: string[] }> }
    expect(cat.cliVersions).toContain(CODEX_MIN_SUPPORTED_VERSION)
    expect(cat.cliVersions).toContain(CODEX_MAX_TESTED_VERSION)
    for (const m of cat.models) for (const v of m.cliVersions ?? []) expect(cat.cliVersions, m.id).toContain(v)
    expect(cat.models.filter((m) => m.cliVersions?.includes('0.156.1')).map((m) => [m.id, m.label])).toEqual([['gpt-6-sol', 'GPT-6-Sol'], ['gpt-6-luna', 'GPT-6-Luna']])
    const rows = buildModelPickerRows(reg, 'codex')
    expect(rows.find((r) => r.value === 'gpt-6-sol')!.label).toBe('GPT-6-Sol')
    expect(rows.find((r) => r.value === 'gpt-6-luna')!.label).toBe('GPT-6-Luna')
  })

  // 2.1.3-beta.11: Codex 0.170.0 lists four models before
  // the seven of 0.157.1, with the labels its catalogue gives (rust-v0.170.0;
  // the real CLI listed the same ids in this order on Windows, macOS and
  // Linux in CI run 44547276658). 0.171.0 lists the same eleven ids in the
  // same order (CI run 44688602365), and so do 0.172.0 (CI run
  // 45756034358, 2.1.3-beta.19) and 0.177.1 (CI run 49077551487,
  // 2.1.3-beta.37), so the four are listed from 0.170.0 on.
  it('names the four models 0.170.0 adds, first, with the labels Codex gives them', () => {
    const cat = catalogueJson as unknown as { cliVersions: string[]; models: Array<{ id: string; label: string; cliVersions?: string[] }> }
    expect(cat.cliVersions).toContain('0.170.0')
    expect(cat.cliVersions).toContain('0.171.0')
    expect(cat.cliVersions).toContain('0.172.0')
    expect(cat.cliVersions).toContain('0.177.1')
    expect(cat.cliVersions).toContain('0.180.0')
    expect(cat.models.filter((m) => m.cliVersions?.[0] === '0.170.0').map((m) => [m.id, m.label, m.cliVersions])).toEqual(NEW_IN_0170.map(([id, label]) => [id, label, ['0.170.0', '0.171.0', '0.172.0', '0.177.1', '0.180.0']]))
    expect(cat.models.slice(1, 5).map((m) => [m.id, m.label])).toEqual(NEW_IN_0170)
    expect(buildModelPickerRows(reg, 'codex').slice(1, 5).map((r) => [r.value, r.label])).toEqual(NEW_IN_0170)
  })

  // CXF38 (2.1.3-beta.38): Codex 0.177.4 lists GPT-6.3-Astra first, before the
  // eleven of 0.177.1 (a CI leg of 2026-12-13, `codex debug models --bundled`:
  // gpt-6.3-astra [low medium high xhigh max ultra persistent]), with the
  // display name codex-rs/models-manager/models.json gives it at rust-v0.177.4.
  // The row carries the levels the app's Codex level list knows: "persistent"
  // is a level this app does not launch yet.
  it('names the model 0.177.4 adds, first, with the name Codex gives it', () => {
    const cat = catalogueJson as unknown as { cliVersions: string[]; models: Array<{ id: string; label: string; cliVersions?: string[] }> }
    expect(cat.cliVersions).toContain('0.177.4')
    // 0.180.0 (2.1.3-beta.45) lists the same twelve.
    expect(cat.models[0]).toEqual({ label: 'GPT-6.3-Astra', id: 'gpt-6.3-astra', cliVersions: ['0.177.4', '0.180.0'] })
    expect(cat.models.filter((m) => m.cliVersions?.includes('0.177.4')).map((m) => m.id)).toEqual(['gpt-6.3-astra'])
    const row = reg.models.find((m) => m.id === 'gpt-6.3-astra')!
    expect(row).toMatchObject({ family: 'codex', label: 'GPT-6.3-Astra', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] })
    expect(buildModelPickerRows(reg, 'codex')[0]).toMatchObject({ value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra' })
  })
})

describe('Codex effort levels per model (row 40)', () => {
  it("offers Codex's own levels, not Claude's", () => {
    expect(effortLevelsFor(reg, 'codex').map((l) => l.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(effortLevelsFor(reg, 'claude').map((l) => l.value)).toEqual(reg.effortLevels.map((l) => l.value))
  })

  it("a registry with no Codex levels offers Codex none, never Claude's", () => {
    const bare = { ...reg, providerEffortLevels: undefined }
    expect(effortLevelsFor(bare, 'codex')).toEqual([])
    expect(buildEffortRows(bare, 'gpt-5.5', 'codex')).toEqual([])
  })

  it('marks the levels a model does not support, as the Codex CLI catalogue lists them', () => {
    const supported = (id: string) => buildEffortRows(reg, id, 'codex').filter((r) => r.supported).map((r) => r.value)
    for (const [id] of NEW_IN_0170) expect(supported(id), id).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(supported('gpt-6-astra')).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(supported('gpt-6-sol')).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(supported('gpt-6-luna')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(supported('gpt-5.6-sol')).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(supported('gpt-5.6-terra')).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(supported('gpt-5.6-luna')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(supported('gpt-5.5')).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(supported('gpt-5.2')).toEqual(['low', 'medium', 'high', 'xhigh'])
  })

  it('keeps the list shape and enables every level for a model it cannot place (Claude rule)', () => {
    const rows = buildEffortRows(reg, 'gpt-9-unknown', 'codex')
    expect(rows.map((r) => r.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
    expect(rows.every((r) => r.supported)).toBe(true)
    expect(buildEffortRows(reg, '', 'codex').every((r) => r.supported)).toBe(true)
  })

  // 2.1.3-beta.3: an id that ends in a digit is not the start of a name whose
  // next character is a digit, so gpt-5.55 is not read as gpt-5.5 any more
  // (nor gpt-5.25 as gpt-5.2). It was, by an id match, and took that model's
  // levels: a launch on it with max dropped the effort. Now only the catch-all
  // pattern places it, a pattern match is not trusted for an effort list, and
  // it is held as any model the registry cannot place: every level runs. The
  // session dialog, the command bar pill and the launch in main all ask
  // codexEffortRuns.
  it('a name that only carries a shipped Codex id\'s number on takes every level: gpt-5.55 runs max', () => {
    expect(resolveModelInfo(reg, 'gpt-5.55')).toMatchObject({ id: 'codex-family', matchKind: 'pattern' })
    expect(codexEffortRuns(reg, 'gpt-5.55', 'max')).toBe(true)
    expect(codexEffortRuns(reg, 'gpt-5.25', 'ultra')).toBe(true)
    expect(buildEffortRows(reg, 'gpt-5.55', 'codex').every((r) => r.supported)).toBe(true)
    // The model itself, its dated id and a name with other text after it keep
    // the model's own levels: no max on gpt-5.5.
    for (const name of ['gpt-5.5', 'gpt-5.5-20260101', 'gpt-5.5-pro']) {
      expect(codexEffortRuns(reg, name, 'max'), name).toBe(false)
      expect(codexEffortRuns(reg, name, 'xhigh'), name).toBe(true)
    }
    // A level Codex's list does not hold never runs, on any name.
    expect(codexEffortRuns(reg, 'gpt-5.55', 'minimal')).toBe(false)
    // No effort is the model's own default: it always runs.
    expect(codexEffortRuns(reg, 'gpt-5.55', undefined)).toBe(true)
  })

  it("never gates one provider's levels by the other provider's model", () => {
    // A Codex model asked about with Claude's levels, and a Claude model with Codex's, is not this
    // provider's model: nothing is disabled on its account.
    expect(buildEffortRows(reg, 'gpt-5.5').every((r) => r.supported)).toBe(true)
    expect(buildEffortRows(reg, 'claude-opus-4-5', 'codex').every((r) => r.supported)).toBe(true)
  })

  it("leaves Claude's effort gating as it was", () => {
    const rows = buildEffortRows(reg, 'claude-opus-4-6')
    expect(rows.map((r) => r.value)).toEqual(reg.effortLevels.map((l) => l.value))
    expect(rows.filter((r) => r.supported).map((r) => r.value)).toEqual(['low', 'medium', 'high', 'max'])
  })

  it('every Codex model lists only levels the Codex level list knows', () => {
    const known = new Set(effortLevelsFor(reg, 'codex').map((l) => l.value))
    for (const m of reg.models.filter((x) => x.family === 'codex' && x.pickable !== false)) {
      expect(m.efforts && m.efforts.length).toBeTruthy()
      for (const e of m.efforts!) expect(known.has(e)).toBe(true)
    }
  })
})
// CXF38 (2.1.3-beta.38): the model and level a Codex tab shows, the one rule
// the strip's Model pill and the sidebar card read.
describe("a Codex tab's model and level (CXF38)", () => {
  it('names a model by its registry name, from its id or its display name, either case, a hyphen or a space alike', () => {
    expect(codexModelLabel(reg, 'gpt-6.3-astra')).toBe('GPT-6.3-Astra')
    expect(codexModelLabel(reg, 'GPT-6.3 Astra')).toBe('GPT-6.3-Astra')
    expect(codexModelLabel(reg, 'gpt-6.1 terra')).toBe('GPT-6.1 Terra')
    for (const none of ['gpt-9-nova', 'codex-family', 'claude-opus-4-8', '', null, undefined]) expect(codexModelLabel(reg, none), String(none)).toBeNull()
  })
  const all = { footer: { model: 'GPT-6.3-Astra', level: 'xhigh' }, reported: 'gpt-6-astra', reportedLevel: 'low', configured: 'gpt-5.5', configuredLevel: 'high' }
  it("the pill: the footer's, else the reported, else the config's", () => {
    expect(codexModelShown(reg, all, { configuredLevel: true })).toEqual({ name: 'GPT-6.3-Astra', level: 'xhigh' })
    expect(codexModelShown(reg, { ...all, footer: null }, { configuredLevel: true })).toEqual({ name: 'GPT-6-Astra', level: 'low' })
    expect(codexModelShown(reg, { ...all, footer: null, reported: null, reportedLevel: null }, { configuredLevel: true })).toEqual({ name: 'GPT-5.5', level: 'high' })
    expect(codexModelShown(reg, {}, { configuredLevel: true })).toEqual({ name: null, level: null })
  })
  it("a footer read at \"default\" shows no level, and a footer's unreadable name falls back to the reported one", () => {
    expect(codexModelShown(reg, { ...all, footer: { model: 'GPT-6.3-Astra', level: null } }, { configuredLevel: true })).toEqual({ name: 'GPT-6.3-Astra', level: null })
    expect(codexModelShown(reg, { ...all, footer: { model: null, level: 'max' } }, { configuredLevel: true })).toEqual({ name: 'GPT-6-Astra', level: 'max' })
  })
  it("the card: the config's level never shows alone", () => {
    expect(codexModelShown(reg, { configured: 'gpt-5.5', configuredLevel: 'high' }, { configuredLevel: false })).toEqual({ name: 'GPT-5.5', level: null })
    expect(codexModelShown(reg, { ...all, footer: null }, { configuredLevel: false })).toEqual({ name: 'GPT-6-Astra', level: 'low' })
  })
  it('a name no registry row is keeps the name as given', () => {
    expect(codexModelShown(reg, { footer: { model: 'GPT-9-Nova', level: 'low' } }, { configuredLevel: true })).toEqual({ name: 'GPT-9-Nova', level: 'low' })
  })
})
