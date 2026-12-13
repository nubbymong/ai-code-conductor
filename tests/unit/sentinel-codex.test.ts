// P3.9 (row 42): Sentinel's Codex version drift finding and the choice of the
// provider its analysis runs on. Pure. 2.1.3-beta.37 (SENTVER): Codex is
// judged as Claude Code is, by a minimum alone: a newer Codex than the newest
// tested raises nothing (the analysis of its release notes says whether it
// breaks anything), and Sentinel's Checks show the version found against the
// newest tested.
import { describe, it, expect } from 'vitest'
import { codexVersionFindings, retiredCodexVersionFindingIds, staleCodexVersionFindingIds } from '../../src/main/sentinel/sentinel-codex'
import { askConductorProviderChoice, askConductorProviderFor, ASK_CONDUCTOR_PROVIDER_SETTING } from '../../src/shared/ask-conductor-provider'
import { findingReachesUser } from '../../src/shared/sentinel-reachability'

const RANGE = { minimum: '0.153.4', maximumTested: '0.156.1' }
const NOW = 1_700_000_000_000

describe('Codex version drift against the minimum (one rule with Claude Code)', () => {
  it('a version inside the range says nothing', () => {
    for (const v of ['0.153.4', '0.155.1', '0.156.1']) {
      expect(codexVersionFindings({ discoveryState: 'found', version: v, compatibility: 'supported' }, RANGE, NOW)).toEqual([])
    }
  })

  it('too old is a severe break: Codex sessions will not start with it', () => {
    const f = codexVersionFindings({ discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }, RANGE, NOW)
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({
      id: 'codex-version:too-old:0.150.0', kind: 'compat', severity: 'high', surface: 1, provider: 'codex',
      affectedFeature: 'sessions', status: 'open', createdAt: NOW,
      title: 'Codex 0.150.0 is older than AI Code Conductor supports',
      badgeText: 'Needs Codex 0.153.4 or newer, currently 0.150.0',
    })
    // The minimum alone: no upper bound is named, as none applies.
    expect(f[0].evidence).toContain('AI Code Conductor needs Codex 0.153.4 or newer.')
    expect(f[0].evidence).not.toContain('0.156.1')
    expect(findingReachesUser(f[0])).toBe(true)
  })

  it('newer than tested raises nothing, as a newer Claude Code raises nothing (the release-notes analysis judges it)', () => {
    for (const v of ['0.156.2', '0.157.1', '0.177.1', '1.0.0']) {
      expect(codexVersionFindings({ discoveryState: 'found', version: v, compatibility: 'too-new' }, RANGE, NOW), v).toEqual([])
      expect(codexVersionFindings({ discoveryState: 'found', version: v, compatibility: 'too-new' }, null, NOW), v).toEqual([])
    }
  })

  it('each version is its own finding (a dismissed one stays dismissed for that version only)', () => {
    const a = codexVersionFindings({ discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }, RANGE, NOW)[0].id
    const b = codexVersionFindings({ discoveryState: 'found', version: '0.151.0', compatibility: 'too-old' }, RANGE, NOW)[0].id
    expect(a).not.toBe(b)
  })

  it('not found, not read, or not a plain version: nothing (the Accounts row says those)', () => {
    expect(codexVersionFindings(null, RANGE, NOW)).toEqual([])
    expect(codexVersionFindings(undefined, RANGE, NOW)).toEqual([])
    for (const discoveryState of ['missing', 'invalid', 'error', 'unchecked'] as const) {
      expect(codexVersionFindings({ discoveryState, version: '0.150.0', compatibility: 'too-old' }, RANGE, NOW)).toEqual([])
    }
    expect(codexVersionFindings({ discoveryState: 'found', compatibility: 'too-old' }, RANGE, NOW)).toEqual([])
    expect(codexVersionFindings({ discoveryState: 'found', version: '0.150.0 <b>', compatibility: 'too-old' }, RANGE, NOW)).toEqual([])
    expect(codexVersionFindings({ discoveryState: 'found', version: '0.150.0', compatibility: 'unknown' }, RANGE, NOW)).toEqual([])
  })

  it('without a stated minimum the finding still says what is wrong, without numbers it does not have', () => {
    const old = codexVersionFindings({ discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }, null, NOW)[0]
    expect(old.badgeText).toBe('Codex 0.150.0 is too old')
    expect(old.evidence).not.toContain('needs Codex')
    const bad = codexVersionFindings({ discoveryState: 'found', version: '0.150.0', compatibility: 'too-old' }, { minimum: 'x', maximumTested: 'y' }, NOW)[0]
    expect(bad.badgeText).toBe('Codex 0.150.0 is too old')
  })

  it('the ids an earlier version stored for a newer Codex are the ones the upgrade closes, and only those', () => {
    const f = (id: string) => ({ id, kind: 'compat' as const, severity: 'warn' as const, title: 't', evidence: 'e', status: 'open' as const, createdAt: 1 })
    const stored = [f('codex-version:too-new:0.177.1'), f('codex-version:too-new:0.157.1'), f('codex-version:too-old:0.150.0'), f('codex-update:0.177.1:0a1b2c3d4e5f'), f('cc:2.1.300:1'), f('models:codex-missing:gpt-5.5')]
    expect(retiredCodexVersionFindingIds(stored)).toEqual(['codex-version:too-new:0.177.1', 'codex-version:too-new:0.157.1'])
    expect(retiredCodexVersionFindingIds([])).toEqual([])
  })
})

describe('a too-old finding closes once its cause is gone (the one finding left for a Codex version)', () => {
  const f = (id: string) => ({ id, kind: 'compat' as const, severity: 'high' as const, title: 't', evidence: 'e', status: 'open' as const, createdAt: 1 })
  const stored = [f('codex-version:too-old:0.150.0'), f('codex-version:too-old:0.151.0'), f('codex-version:too-new:0.177.1'), f('codex-update:0.177.1:0a1b2c3d4e5f'), f('cc:2.1.300:1'), f('models:codex-missing:gpt-5.5')]

  it('a version at or above the minimum closes every too-old finding, whatever the version it named', () => {
    for (const compatibility of ['supported', 'too-new'] as const) {
      expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', version: '0.155.1', compatibility }), compatibility).toEqual(['codex-version:too-old:0.150.0', 'codex-version:too-old:0.151.0'])
    }
  })

  it('a version still too old keeps its own finding and closes the ones other versions raised', () => {
    expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', version: '0.151.0', compatibility: 'too-old' })).toEqual(['codex-version:too-old:0.150.0'])
    expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', version: '0.152.0', compatibility: 'too-old' })).toEqual(['codex-version:too-old:0.150.0', 'codex-version:too-old:0.151.0'])
  })

  it('when nothing can be told (not found, no readable version, an unknown reading) nothing is closed', () => {
    expect(staleCodexVersionFindingIds(stored, null)).toEqual([])
    expect(staleCodexVersionFindingIds(stored, undefined)).toEqual([])
    for (const discoveryState of ['missing', 'invalid', 'error', 'unchecked'] as const) {
      expect(staleCodexVersionFindingIds(stored, { discoveryState, version: '0.155.1', compatibility: 'supported' }), discoveryState).toEqual([])
    }
    expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', compatibility: 'supported' })).toEqual([])
    expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', version: '0.155.1 <b>', compatibility: 'supported' })).toEqual([])
    for (const compatibility of ['unknown', 'unsupported'] as const) {
      expect(staleCodexVersionFindingIds(stored, { discoveryState: 'found', version: '0.155.1', compatibility }), compatibility).toEqual([])
    }
    expect(staleCodexVersionFindingIds([], { discoveryState: 'found', version: '0.155.1', compatibility: 'supported' })).toEqual([])
  })
})

describe("which assistant Ask Conductor runs on (OD27 M4)", () => {
  it('the one that is on; with both on, the Ask Conductor choice, Claude Code by default', () => {
    expect(askConductorProviderFor(true, false, null)).toBe('claude')
    expect(askConductorProviderFor(false, true, null)).toBe('codex')
    expect(askConductorProviderFor(false, true, { [ASK_CONDUCTOR_PROVIDER_SETTING]: 'claude' })).toBe('codex')
    expect(askConductorProviderFor(true, false, { [ASK_CONDUCTOR_PROVIDER_SETTING]: 'codex' })).toBe('claude')
    expect(askConductorProviderFor(true, true, null)).toBe('claude')
    expect(askConductorProviderFor(true, true, {})).toBe('claude')
    expect(askConductorProviderFor(true, true, { [ASK_CONDUCTOR_PROVIDER_SETTING]: 'codex' })).toBe('codex')
    expect(askConductorProviderFor(false, false, { [ASK_CONDUCTOR_PROVIDER_SETTING]: 'codex' })).toBeNull()
  })

  it('reads the saved choice strictly: only exactly "codex" is Codex', () => {
    expect(ASK_CONDUCTOR_PROVIDER_SETTING).toBe('askConductorProvider')
    for (const v of [undefined, null, '', 'Codex', 'CODEX', 'claude', 1, true, ['codex'], { codex: true }]) {
      expect(askConductorProviderChoice({ askConductorProvider: v }), String(v)).toBe('claude')
    }
    expect(askConductorProviderChoice({ askConductorProvider: 'codex' })).toBe('codex')
    expect(askConductorProviderChoice(null)).toBe('claude')
    expect(askConductorProviderChoice('codex')).toBe('claude')
    // An inherited key is not a saved choice.
    expect(askConductorProviderChoice(Object.create({ askConductorProvider: 'codex' }))).toBe('claude')
  })
})
