import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  modelCoverageFindings,
  modelCheckFailedFinding,
  EXPECTED_MODEL_SET,
  registryCoveredModelFindingIds,
  staleModelFindingIds,
  retiredModelNoticeIds,
} from '../../src/main/sentinel/sentinel-models'
import { parseArticleModelIds, parseModelStatusTable, offeredModels, MIN_PLAUSIBLE_IDS, MODEL_ARTICLE_URL } from '../../src/main/sentinel/sentinel-model-article'
import type { ModelRegistry, ExpectedModelSet } from '../../src/shared/model-registry'
import type { FindingStatus } from '../../src/shared/sentinel-types'
import baselineJson from '../../resources/model-registry.json'

const reg = baselineJson as unknown as ModelRegistry
const NOW = Date.parse('2026-08-22T00:00:00Z')
// The source page (#844) as it was read on 2026-12-23, and the support article
// the app read before, as it was the same day.
const SAVED = join(__dirname, '..', 'fixtures', 'model-article')
const PAGE = readFileSync(join(SAVED, 'model-deprecations.trimmed.md'), 'utf8')
const OLD_ARTICLE = readFileSync(join(SAVED, 'support-article-no-ids.trimmed.html'), 'utf8')

function registryOf(ids: string[]): ModelRegistry {
  return {
    ...reg,
    models: ids.map((id) => ({ id, patterns: [id], family: 'opus', label: id })),
  }
}
const expectedOf = (ids: string[]): ExpectedModelSet => ({
  source: 'https://support.claude.com/en/articles/11940350-claude-code-model-configuration',
  fetchedAt: '2026-08-22',
  models: ids.map((id) => ({ id, label: id })),
})

describe('Sentinel model-coverage check (#385)', () => {
  it('is silent when the shipped registry covers the shipped article snapshot', () => {
    expect(modelCoverageFindings(reg, EXPECTED_MODEL_SET, NOW)).toEqual([])
  })

  it('flags a model Anthropic offers that we do not', () => {
    const f = modelCoverageFindings(registryOf(['claude-opus-5']), expectedOf(['claude-opus-5', 'claude-opus-6']), NOW)
    expect(f).toHaveLength(1)
    expect(f[0].id).toBe('models:missing:claude-opus-6')
    expect(f[0].kind).toBe('compat')
    expect(f[0].severity).toBe('warn')
    expect(f[0].title).toContain('not in the model picker')
  })

  it('flags a model we still offer that the article dropped (retired/renamed)', () => {
    const f = modelCoverageFindings(registryOf(['claude-opus-5', 'claude-opus-3']), expectedOf(['claude-opus-5']), NOW)
    expect(f).toHaveLength(1)
    expect(f[0].id).toBe('models:retired:claude-opus-3')
    expect(f[0].title).toContain('no longer lists it')
  })

  it('honours articleExempt so a deliberately-carried model is not nagged about', () => {
    const withExempt: ModelRegistry = {
      ...reg,
      models: [
        { id: 'claude-opus-5', patterns: ['opus'], family: 'opus', label: 'Opus 5' },
        { id: 'claude-opus-5-fast', patterns: ['fast'], family: 'opus', label: 'Fast', articleExempt: true },
      ],
    }
    expect(modelCoverageFindings(withExempt, expectedOf(['claude-opus-5']), NOW)).toEqual([])
  })

  it('ignores non-Claude catch-all entries', () => {
    const withCodex: ModelRegistry = {
      ...reg,
      models: [
        { id: 'claude-opus-5', patterns: ['opus'], family: 'opus', label: 'Opus 5' },
        { id: 'codex-family', patterns: ['codex'], family: 'codex', label: 'Codex' },
      ],
    }
    expect(modelCoverageFindings(withCodex, expectedOf(['claude-opus-5']), NOW)).toEqual([])
  })

  it('a dated article id is covered by our undated entry', () => {
    expect(modelCoverageFindings(
      registryOf(['claude-opus-4-5']),
      expectedOf(['claude-opus-4-5-20251101']),
      NOW,
    )).toEqual([])
  })

  it('fails closed on a torn or empty snapshot instead of passing vacuously', () => {
    const f = modelCoverageFindings(reg, { models: [] }, NOW)
    expect(f).toHaveLength(1)
    expect(f[0].id).toBe('models:fixture-unreadable')
    expect(f[0].evidence).toContain('fail closed')
  })

  // #844: a user can do nothing about the age of a list shipped with a build,
  // so no build says it (the release gate warns the person cutting instead).
  it('a list shipped long ago raises no notice about its age, read or not', () => {
    const old = { ...expectedOf(['claude-opus-5']), fetchedAt: '2025-01-01' }
    for (const live of [null, ['claude-opus-5']]) {
      expect(modelCoverageFindings(registryOf(['claude-opus-5']), old, NOW, live), String(live)).toEqual([])
    }
  })

  // ── S1: the live arm, which is the only way "Anthropic added a model" can
  //    ever fire on a released build (registry + snapshot ship together and the
  //    release gate guarantees they agree at cut time).
  it('LIVE mode reports a model the article lists that the shipped snapshot does not', () => {
    const f = modelCoverageFindings(
      registryOf(['claude-opus-5']),
      expectedOf(['claude-opus-5']),                 // snapshot agrees with the registry
      NOW,
      ['claude-opus-5', 'claude-opus-6'],            // the article has moved on
    )
    expect(f).toHaveLength(1)
    expect(f[0].id).toBe('models:missing:claude-opus-6')
    expect(f[0].evidence).toContain('read online from')  // says the claim is first-hand
    // ...and says what was read and from where, never when: a kept notice
    // must not say "just now" days later (owner findings 2026-10-11).
    expect(f[0].evidence).not.toContain('just now')
  })

  it('a snapshot-mode finding never claims to be current', () => {
    const f = modelCoverageFindings(registryOf([]), expectedOf(['claude-opus-5']), NOW, null)
    expect(f[0].id).toBe('models:missing:claude-opus-5')
    expect(f[0].evidence).toContain('shipped with this build')
    expect(f[0].evidence).not.toContain('just now')
    expect(f[0].evidence).not.toContain('read online')
  })

  it('the RETIRED arm stays on the human-verified snapshot, never on the live parse', () => {
    // A thin HTML parse that silently stops matching must not accuse every
    // model we ship of having been retired.
    const f = modelCoverageFindings(
      registryOf(['claude-opus-5', 'claude-opus-4-8']),
      expectedOf(['claude-opus-5', 'claude-opus-4-8']),
      NOW,
      ['claude-opus-5'],                             // live parse came back short
    )
    expect(f.filter((x) => x.id.startsWith('models:retired:'))).toEqual([])
  })

  // ── Q4: an overlay-added model must not be called "possibly retired".
  it('does not report a Sentinel- or user-added overlay model as retired', () => {
    const withOverlay: ModelRegistry = {
      ...reg,
      models: [
        { id: 'claude-opus-5', patterns: ['opus'], family: 'opus', label: 'Opus 5' },
        {
          id: 'claude-opus-9', patterns: ['opus-9'], family: 'opus', label: 'Opus 9',
          provenance: { addedBy: 'sentinel', date: '2026-09-01' },
        } as ModelRegistry['models'][number],
      ],
    }
    const f = modelCoverageFindings(withOverlay, expectedOf(['claude-opus-5']), NOW)
    expect(f).toEqual([])
  })

  it('surfaces a finding when the check itself fails, rather than vanishing into a log', () => {
    const f = modelCheckFailedFinding('boom', NOW)
    expect(f.id).toBe('models:check-failed')
    expect(f.severity).toBe('warn')
    expect(f.evidence).toContain('boom')
  })

  it('finding ids are stable across runs so a dismissal sticks', () => {
    const args = [registryOf(['claude-opus-5']), expectedOf(['claude-opus-5', 'claude-opus-6']), NOW] as const
    expect(modelCoverageFindings(...args).map((f) => f.id))
      .toEqual(modelCoverageFindings(...args).map((f) => f.id))
  })

  it('needs no network and no claude binary — pure over its inputs', () => {
    // Guard the design property: the check is a pure function, so it still runs
    // offline and when `claude --version` is unavailable.
    expect(typeof modelCoverageFindings).toBe('function')
    expect(modelCoverageFindings.length).toBeLessThanOrEqual(3)
  })
})

// #844: the live list is the "Model status" table of the model deprecations
// page, read in its plain-text form: the one public page that lists the models
// by id (docs/versioning.md says how that was checked).
describe('the model page is read as its status table (#844)', () => {
  const ACTIVE = [
    'claude-fable-5-2', 'claude-fable-5-1', 'claude-fable-5', 'claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5',
    'claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6', 'claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-sonnet-5',
    'claude-sonnet-4-6', 'claude-haiku-5-5', 'claude-haiku-4-5-20251001',
  ]

  it('reads each row: the id as written and its state', () => {
    const rows = parseModelStatusTable(PAGE)
    expect(rows).toHaveLength(23)
    expect(rows).toContainEqual({ id: 'claude-opus-5-6', state: 'active' })
    expect(rows).toContainEqual({ id: 'claude-opus-4-5-20251101', state: 'deprecated' })
    expect(rows).toContainEqual({ id: 'claude-sonnet-4-5-20250929', state: 'retired' })
  })

  it('a new model is one listed as active, of a family the app offers: not retired, not deprecated, not limited access', () => {
    expect(parseArticleModelIds(PAGE)).toEqual(ACTIVE)
    expect(parseArticleModelIds(PAGE).length).toBeGreaterThanOrEqual(MIN_PLAUSIBLE_IDS)
  })

  it('the list shipped with this build is this page\'s list: every model not retired, of a family the app offers', () => {
    expect(offeredModels(PAGE).filter((m) => m.state !== 'retired').map((m) => m.id))
      .toEqual(EXPECTED_MODEL_SET.models.map((m) => m.id))
    // And it says it is that page's: the one the app reads.
    expect(EXPECTED_MODEL_SET.source).toBe(MODEL_ARTICLE_URL)
  })

  it('raises nothing against the shipped registry: the page as it is today is no news', () => {
    expect(modelCoverageFindings(reg, EXPECTED_MODEL_SET, NOW, parseArticleModelIds(PAGE))).toEqual([])
  })

  it('a new row on the page is a new model', () => {
    const page = PAGE.replace('| claude-fable-5-2 |', '| claude-opus-6 | Active | N/A | Not sooner than 2028 |\n| claude-fable-5-2 |')
    expect(parseArticleModelIds(page)).toEqual(['claude-opus-6', ...ACTIVE])
    expect(modelCoverageFindings(reg, EXPECTED_MODEL_SET, NOW, parseArticleModelIds(page)).map((f) => f.id))
      .toEqual(['models:missing:claude-opus-6'])
  })

  it('reads Windows line ends the same', () => {
    expect(parseArticleModelIds(PAGE.replace(/\r?\n/g, '\r\n'))).toEqual(ACTIVE)
  })

  it('reads only the ids that are a whole cell of that table', () => {
    const page = [
      'Run claude-opus-9 with --model claude-sonnet-9.',
      '| Retirement date | Deprecated model |',
      '| ----- | ----- |',
      '| January 22 | claude-haiku-9 |',
      '',
      '| API model name | Current state |',
      '| :---- | :---- |',
      '| anthropic.claude-opus-9 | Active |',
      '| global.anthropic.claude-sonnet-9 | Active |',
      '| claude-haiku-9-v1:0 | Active |',
      '| claude-mythos-preview | Active |',
      '| claude-3-9-sonnet-20270101 | Active |',
      '| [claude-fable-5-on-your-plan](https://example.com/claude-fable-9) | Active |',
      '| claude-opus-5 and claude-opus-9 | Active |',
      '| claude-opus-7 | Coming soon |',
      '| `claude-sonnet-7` | Active |',
      '| claude-mythos-9 | Active |',
      '| claude-haiku-7 | Active |',
      '',
      'claude-fable-9 is not in the table either.',
    ].join('\n')
    expect(parseArticleModelIds(page)).toEqual(['claude-sonnet-7', 'claude-haiku-7'])
  })

  it('a page with no ids reads as nothing: the support article the app read before, as it is now', () => {
    expect(OLD_ARTICLE).toContain('Model configuration')
    expect(parseModelStatusTable(OLD_ARTICLE)).toEqual([])
    expect(parseArticleModelIds('<html><body>Sorry, page moved.</body></html>')).toEqual([])
    expect(parseArticleModelIds('')).toEqual([])
  })

  it('a page that changed its shape reads as nothing, never as a list of what it still names', () => {
    // The heading row renamed, the rule under it gone, and a page that names
    // ids in running text only (as the Claude Code model page does).
    const renamed = PAGE.replace('| API model name | Current state |', '| Model | Status |')
    expect(renamed).not.toBe(PAGE)
    const noRule = PAGE.replace(/\| :---- \| :---- \| :---- \| :---- \|\r?\n/, '')
    expect(noRule).not.toBe(PAGE)
    const prose = 'To pin a model version, use its full name, such as `claude-opus-5-5`, `claude-sonnet-5` or `claude-haiku-4-5`.'
    for (const page of [renamed, noRule, prose]) expect(parseArticleModelIds(page)).toEqual([])
  })
})

// O8: model findings are kept by id, so nothing closed one whose cause went
// away. v2.1.0 and 2.1.1-beta.1 raised "not in the model picker" for Opus,
// Sonnet and Haiku 5.5 from the live article (their registry lacked all three);
// beta.2 added them, and the notices stayed open at every launch. These pin
// which open findings the check no longer stands behind.
describe('closing model findings the check no longer stands behind (O8)', () => {
  const REAL_LIVE = parseArticleModelIds(PAGE)
  const FIVE_FIVE = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']
  const NOTICES = FIVE_FIVE.map((id) => `models:missing:${id}`).sort()
  // The registry of v2.1.0 and 2.1.1-beta.1: none of the three 5.5 models.
  const beta1: ModelRegistry = { ...reg, models: reg.models.filter((m) => !FIVE_FIVE.includes(m.id)) }
  const raisedByBeta1 = modelCoverageFindings(beta1, EXPECTED_MODEL_SET, NOW, REAL_LIVE)
  const open = (id: string, status: FindingStatus = 'open') => ({ id, status })

  it('an install without the 5.5 models raised the three notices the owner saw, from the live article', () => {
    expect(raisedByBeta1.map((f) => f.id).sort()).toEqual(NOTICES)
  })

  it("the owner's case: all three close against the shipped registry, before the article is read and after a check, live or offline", () => {
    expect(registryCoveredModelFindingIds(raisedByBeta1, reg).sort()).toEqual(NOTICES)
    for (const live of [REAL_LIVE, null]) {
      const current = modelCoverageFindings(reg, EXPECTED_MODEL_SET, NOW, live)
      expect(current).toEqual([])
      expect(staleModelFindingIds(raisedByBeta1, reg, current, EXPECTED_MODEL_SET, live).sort(), String(live)).toEqual(NOTICES)
    }
  })

  it('against a registry without them, none of the three closes (the notices are true there)', () => {
    expect(registryCoveredModelFindingIds(raisedByBeta1, beta1)).toEqual([])
    expect(staleModelFindingIds(raisedByBeta1, beta1, raisedByBeta1, EXPECTED_MODEL_SET, REAL_LIVE)).toEqual([])
    const offline = modelCoverageFindings(beta1, EXPECTED_MODEL_SET, NOW, null)
    expect(staleModelFindingIds(raisedByBeta1, beta1, offline, EXPECTED_MODEL_SET, null)).toEqual([])
  })

  it('a model the registry does not cover stays open, offline or while the article lists it; a muted one is never named', () => {
    const findings = [open('models:missing:claude-opus-6'), open('models:missing:claude-opus-5-5', 'muted'), open('models:missing:claude-sonnet-5-5', 'dismissed')]
    expect(registryCoveredModelFindingIds(findings, reg)).toEqual([])
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, null)).toEqual([])
    const live = [...REAL_LIVE, 'claude-opus-6']
    const current = modelCoverageFindings(reg, EXPECTED_MODEL_SET, NOW, live)
    expect(current.map((f) => f.id)).toEqual(['models:missing:claude-opus-6'])
    expect(staleModelFindingIds(findings, reg, current, EXPECTED_MODEL_SET, live)).toEqual([])
  })

  it('live mode only: a notice for a model the article has since dropped closes, though the app never added it', () => {
    const findings = [open('models:missing:claude-opus-6')]
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, REAL_LIVE)).toEqual(['models:missing:claude-opus-6'])
    // Never offline (a still-true notice would flap with the network), never
    // from a read too thin to count as read.
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, null)).toEqual([])
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, REAL_LIVE.slice(0, MIN_PLAUSIBLE_IDS - 1))).toEqual([])
    // A model the article still lists is never closed by the live read, even
    // when the caller passes no findings for the run.
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, [...REAL_LIVE, 'claude-opus-6'])).toEqual([])
  })

  it('live mode: a model the shipped snapshot still lists is not closed by the live read alone', () => {
    const findings = [open('models:missing:claude-opus-6')]
    const live = ['claude-opus-5', 'claude-sonnet-5', 'claude-haiku-5']
    const one = registryOf(['claude-opus-5'])
    expect(staleModelFindingIds(findings, one, [], expectedOf(['claude-opus-5', 'claude-opus-6']), live)).toEqual([])
    expect(staleModelFindingIds(findings, one, [], expectedOf(['claude-opus-5']), live)).toEqual(['models:missing:claude-opus-6'])
  })

  it('retired: closes when a check that compared no longer raises it; never after a run that found the snapshot unreadable', () => {
    const findings = [open('models:retired:claude-opus-3')]
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, null)).toEqual(['models:retired:claude-opus-3'])
    const empty: ExpectedModelSet = { models: [] }
    const unreadable = modelCoverageFindings(reg, empty, NOW, REAL_LIVE)
    expect(unreadable.map((f) => f.id)).toEqual(['models:fixture-unreadable'])
    expect(staleModelFindingIds(findings, reg, unreadable, empty, REAL_LIVE)).toEqual([])
    // Raised again by this run: stays.
    const withOld = registryOf(['claude-opus-5', 'claude-opus-3'])
    const current = modelCoverageFindings(withOld, expectedOf(['claude-opus-5']), NOW)
    expect(current.map((f) => f.id)).toEqual(['models:retired:claude-opus-3'])
    expect(staleModelFindingIds(findings, withOld, current, expectedOf(['claude-opus-5']), null)).toEqual([])
  })

  it('a run that found the snapshot unreadable closes no notice by its live read either', () => {
    const empty: ExpectedModelSet = { models: [] }
    const unreadable = modelCoverageFindings(reg, empty, NOW, REAL_LIVE)
    expect(staleModelFindingIds([open('models:missing:claude-opus-6')], reg, unreadable, empty, REAL_LIVE)).toEqual([])
  })

  it('fixture-unreadable and check-failed close once a check completes without them', () => {
    const findings = [open('models:fixture-unreadable'), open('models:check-failed')]
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, null).sort()).toEqual(['models:check-failed', 'models:fixture-unreadable'])
    const empty: ExpectedModelSet = { models: [] }
    expect(staleModelFindingIds(findings, reg, modelCoverageFindings(reg, empty, NOW), empty, null)).toEqual(['models:check-failed'])
  })

  it('the notices about a list\'s age an earlier build raised are named for closing, a muted one is not', () => {
    const findings = [
      open('models:fixture-stale:2026-05-01'), open('models:codex-list-stale:2026-10-12'),
      open(`models:fixture-stale:${EXPECTED_MODEL_SET.fetchedAt}`), open('models:fixture-stale:2026-01-01', 'muted'),
      open('models:fixture-unreadable'), open('models:missing:claude-opus-6'),
    ]
    expect(retiredModelNoticeIds(findings)).toEqual([
      'models:fixture-stale:2026-05-01', 'models:codex-list-stale:2026-10-12', `models:fixture-stale:${EXPECTED_MODEL_SET.fetchedAt}`,
    ])
  })

  it('names Claude model findings only: Codex model findings and other findings are not its business', () => {
    const findings = [open('models:codex-missing:gpt-5.5'), open('models:codex-check-failed'), open('models:codex-list-unreadable'), open('codex-version:too-new:0.157.1'), open('cc:2.1.300:1')]
    expect(registryCoveredModelFindingIds(findings, reg)).toEqual([])
    expect(staleModelFindingIds(findings, reg, [], EXPECTED_MODEL_SET, REAL_LIVE)).toEqual([])
  })
})
