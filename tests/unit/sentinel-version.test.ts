import { describe, it, expect } from 'vitest'
import { parseClaudeVersion, compareSemver } from '../../src/main/sentinel/sentinel-version'
import { minVersionFindings, staleMinVersionFindingIds } from '../../src/main/providers/claude/version-check'
import manifestJson from '../../resources/sentinel-assumption-manifest.json'

describe('parseClaudeVersion', () => {
  it.each([
    ['2.0.13 (Claude Code)', '2.0.13'],
    ['claude 2.1.0', '2.1.0'],
    ['2.1.0-beta.1', '2.1.0-beta.1'],
    ['garbage with no version', null],
  ])('%s -> %s', (raw, v) => expect(parseClaudeVersion(raw)).toBe(v))
})

describe('compareSemver', () => {
  it('orders correctly', () => {
    expect(compareSemver('2.0.13', '2.1.0')).toBeLessThan(0)
    expect(compareSemver('2.1.0', '2.1.0')).toBe(0)
    expect(compareSemver('2.10.0', '2.9.9')).toBeGreaterThan(0)
  })
})

describe('minVersionFindings', () => {
  const manifest = [{ id: 'x', area: 'a', contract: 'c', files: [], failureMode: 'f', severity: 'high',
    configFixable: false, affectedFeature: 'logs', minCcVersion: '2.5.0' }]
  it('older CC -> compat finding', () => {
    expect(minVersionFindings('2.4.0', manifest as never)).toHaveLength(1)
  })
  it('newer CC -> none', () => {
    expect(minVersionFindings('2.6.0', manifest as never)).toHaveLength(0)
  })
})

describe('staleMinVersionFindingIds (a minimum finding closes once its cause is gone)', () => {
  const gate = (id: string, minCcVersion: string) => ({ id, area: 'a', contract: 'c', files: [], failureMode: 'f', severity: 'high', configFixable: false, affectedFeature: 'logs', minCcVersion })
  const manifest = [gate('x', '2.5.0'), gate('y', '2.7.0')]
  const stored = (...ids: string[]) => ids.map((id) => ({ id, kind: 'compat' as const, severity: 'high' as const, title: 't', evidence: 'e', status: 'open' as const, createdAt: 1 }))
  it('names the stored minimum findings the installed version no longer trips, and only those', () => {
    const s = stored('minver:x', 'minver:y', 'minver:gone', 'models:missing:a', 'cc:2.6.0:1')
    expect(staleMinVersionFindingIds(s, '2.6.0', manifest as never)).toEqual(['minver:x', 'minver:gone'])
    expect(staleMinVersionFindingIds(s, '2.4.0', manifest as never)).toEqual(['minver:gone'])
    expect(staleMinVersionFindingIds(s, '2.8.0', manifest as never)).toEqual(['minver:x', 'minver:y', 'minver:gone'])
    expect(staleMinVersionFindingIds([], '2.8.0', manifest as never)).toEqual([])
  })
})

describe('shipped manifest', () => {
  it('parses, has >= 18 entries, every entry well-formed', () => {
    const m = manifestJson as Array<Record<string, unknown>>
    expect(m.length).toBeGreaterThanOrEqual(18)
    for (const e of m) {
      expect(typeof e.id).toBe('string')
      expect(typeof e.contract).toBe('string')
      expect(['info', 'warn', 'high']).toContain(e.severity)
      expect(typeof e.configFixable).toBe('boolean')
    }
  })
  it('ids are unique', () => {
    const ids = (manifestJson as Array<{ id: string }>).map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('shipped manifest currently carries no minCcVersion gates', () => {
    expect(minVersionFindings('0.0.1', manifestJson as never)).toHaveLength(0)
  })
})
