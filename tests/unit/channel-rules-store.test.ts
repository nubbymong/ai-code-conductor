// tests/unit/channel-rules-store.test.ts
import { describe, it, expect, beforeEach, vi } from 'vitest'
const store = new Map<string, unknown>()
const writes = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../src/main/channel-storage', () => ({
  readJsonFile: <T>(name: string, seed: () => T): T => (store.has(name) ? store.get(name) as T : seed()),
  writeJsonFile: (name: string, data: unknown) => { writes.count++; store.set(name, data); return true },
}))
const { loadRules, BUILTIN_RULES, saveRule } = await import('../../src/main/channel-rules-store')
import type { ChannelRule } from '../../src/shared/channel-types'

const FILE = 'rules.json'

describe('channel-rules-store', () => {
  beforeEach(() => { store.clear(); writes.count = 0 })
  it('seeds exactly 4 built-in rules with stable ids', () => {
    const rules = loadRules()
    expect(rules).toHaveLength(4)
    expect(rules.map(r => r.id).sort()).toEqual(
      ['attention-pulse', 'memory-broadcast', 'pr-cascade', 'rate-limit-guard'])
    expect(rules.every(r => r.builtin === true)).toBe(true)
  })
  it('every built-in is enabled by default', () => {
    expect(BUILTIN_RULES.every(r => r.enabled)).toBe(true)
  })
  it('saveRule on a built-in persists an override, not a duplicate', () => {
    saveRule({ ...BUILTIN_RULES[0], enabled: false })
    const rules = loadRules()
    expect(rules).toHaveLength(4)
    expect(rules.find(r => r.id === BUILTIN_RULES[0].id)!.enabled).toBe(false)
  })
})

// The built-in Codex Routing rule sent a Codex
// review of a pull request to the session that wrote it. Nothing in the app
// ever made such a review, so it could never fire, and it was removed. A user
// who had it kept its saved copy in the rules file, under `overrides`.
describe('the removed Codex Routing rule', () => {
  beforeEach(() => { store.clear(); writes.count = 0 })

  const userRule = (id: string, name: string, event: string): ChannelRule => ({
    id, name, enabled: true, fireCount: 4, when: { event }, then: { template: 'A note: {findings}', target: 'pr-author' },
  })

  it('is no longer a built-in, and no built-in listens for a Codex review', () => {
    expect(BUILTIN_RULES.map(r => r.id)).not.toContain('codex-routing')
    expect(BUILTIN_RULES.filter(r => /codex/i.test(r.when.event))).toEqual([])
    expect(loadRules().map(r => r.id)).not.toContain('codex-routing')
  })

  it('the copy the app saved of it is dropped from the rules file once, and nothing else in the file changes', () => {
    const mine = userRule('user-1', 'My rule', 'pr:merged')
    // The app's own save of a built-in that is still shipped and has no
    // cooldown has the same shape as the retired rule's copy. It is what a
    // real rules file holds next to it, and it must stay.
    const pulse = { enabled: true, fireCount: 7, lastFiredAt: '2026-11-22T09:00:00.000Z' }
    // A saved copy that does not say whether it is on counts as on, as the
    // built-in shipped.
    const untouched = [
      { enabled: true, fireCount: 3, lastFiredAt: '2026-11-20T10:00:00.000Z' },
      { fireCount: 2 },
      {},
    ]
    for (const copy of untouched) {
      store.clear()
      writes.count = 0
      store.set(FILE, {
        schemaVersion: 1,
        rules: [mine],
        overrides: {
          'codex-routing': structuredClone(copy),
          'pr-cascade': { enabled: false, fireCount: 2 },
          'attention-pulse': structuredClone(pulse),
        },
      })
      const rules = loadRules()
      expect(rules.map(r => r.id), JSON.stringify(copy)).not.toContain('codex-routing')
      expect(rules.find(r => r.id === 'pr-cascade')!.enabled, JSON.stringify(copy)).toBe(false)
      expect(rules.find(r => r.id === 'attention-pulse')!.fireCount, JSON.stringify(copy)).toBe(7)
      expect(store.get(FILE), JSON.stringify(copy)).toEqual({
        schemaVersion: 1,
        rules: [mine],
        overrides: { 'pr-cascade': { enabled: false, fireCount: 2 }, 'attention-pulse': pulse },
      })
      expect(writes.count, JSON.stringify(copy)).toBe(1)
      loadRules()
      loadRules()
      expect(writes.count, JSON.stringify(copy)).toBe(1)
    }
  })

  it('a copy someone changed (switched off, given a cooldown, or holding anything else) is left in the file as it is, and never used', () => {
    const changed: unknown[] = [
      { enabled: false, fireCount: 0 },
      { enabled: true, cooldownMs: 5000, fireCount: 1 },
      { enabled: true, fireCount: 1, then: { template: 'My own text', target: 'pr-author' } },
      // Not a copy the app could have written at all: left alone, and loading
      // the rules does not fail on it.
      null,
      [],
      'x',
      7,
      true,
    ]
    for (const copy of changed) {
      store.clear()
      writes.count = 0
      const file = { schemaVersion: 1, rules: [], overrides: { 'codex-routing': copy } }
      store.set(FILE, structuredClone(file))
      const rules = loadRules()
      expect(rules.map(r => r.id), JSON.stringify(copy)).not.toContain('codex-routing')
      expect(store.get(FILE), JSON.stringify(copy)).toEqual(file)
      expect(writes.count, JSON.stringify(copy)).toBe(0)
    }
  })

  it('a rule the user made is never touched, even one with the same id, name and event', () => {
    const sameId = userRule('codex-routing', 'Codex Routing', 'codex-review:complete')
    const sameName = userRule('user-2', 'Codex Routing', 'codex-review:complete')
    store.set(FILE, {
      schemaVersion: 1,
      rules: [sameId, sameName],
      overrides: { 'codex-routing': { enabled: true, fireCount: 9, lastFiredAt: '2026-11-21T08:00:00.000Z' } },
    })
    const rules = loadRules()
    expect(rules.filter(r => !r.builtin)).toEqual([sameId, sameName])
    expect(store.get(FILE)).toEqual({ schemaVersion: 1, rules: [sameId, sameName], overrides: {} })
    expect(writes.count).toBe(1)
  })

  it('a rules file of another schema version, one with nothing to drop, or no file at all, is never written', () => {
    const files = [
      { schemaVersion: 2, rules: [], overrides: { 'codex-routing': { enabled: true, fireCount: 1 } } },
      { schemaVersion: 1, rules: [], overrides: { 'pr-cascade': { enabled: false } } },
      // The app's own copy of a built-in that is still shipped is nothing to drop.
      { schemaVersion: 1, rules: [], overrides: { 'attention-pulse': { enabled: true, fireCount: 7, lastFiredAt: '2026-11-22T09:00:00.000Z' } } },
      { schemaVersion: 1, rules: [] },
    ]
    for (const file of files) {
      store.clear()
      writes.count = 0
      store.set(FILE, structuredClone(file))
      loadRules()
      expect(store.get(FILE), JSON.stringify(file)).toEqual(file)
      expect(writes.count, JSON.stringify(file)).toBe(0)
    }
    store.clear()
    writes.count = 0
    loadRules()
    expect(store.has(FILE)).toBe(false)
    expect(writes.count).toBe(0)
  })
})

// The built-in CI Self-Heal rule put a note in a session's prompt when a
// workflow run failed. The app no longer does that, so the rule is gone. It
// shipped with a cooldown of 60 s, so the copy the app saved of it holds one.
describe('the removed CI Self-Heal rule', () => {
  beforeEach(() => { store.clear(); writes.count = 0 })

  it('is no longer a built-in, and no built-in listens for a failed run', () => {
    expect(BUILTIN_RULES.map(r => r.id)).not.toContain('ci-self-heal')
    expect(BUILTIN_RULES.filter(r => r.when.event === 'ci:failed')).toEqual([])
    expect(loadRules().map(r => r.id)).not.toContain('ci-self-heal')
  })

  it('the copy the app saved of it, with the cooldown it shipped with, is dropped once and nothing else changes', () => {
    const guard = { enabled: true, cooldownMs: 300000, fireCount: 2, lastFiredAt: '2026-12-01T09:00:00.000Z' }
    for (const copy of [
      { enabled: true, cooldownMs: 60000, fireCount: 3, lastFiredAt: '2026-12-02T10:00:00.000Z' },
      { enabled: true, fireCount: 1 },
      {},
    ]) {
      store.clear()
      writes.count = 0
      store.set(FILE, { schemaVersion: 1, rules: [], overrides: { 'ci-self-heal': structuredClone(copy), 'rate-limit-guard': structuredClone(guard) } })
      expect(loadRules().map(r => r.id), JSON.stringify(copy)).not.toContain('ci-self-heal')
      expect(store.get(FILE), JSON.stringify(copy)).toEqual({ schemaVersion: 1, rules: [], overrides: { 'rate-limit-guard': guard } })
      loadRules()
      expect(writes.count, JSON.stringify(copy)).toBe(1)
    }
  })

  it('a copy someone changed is left in the file as it is, and never used', () => {
    for (const copy of [
      { enabled: false, cooldownMs: 60000, fireCount: 0 },
      { enabled: true, cooldownMs: 5000, fireCount: 1 },
    ]) {
      store.clear()
      writes.count = 0
      const file = { schemaVersion: 1, rules: [], overrides: { 'ci-self-heal': copy } }
      store.set(FILE, structuredClone(file))
      expect(loadRules().map(r => r.id), JSON.stringify(copy)).not.toContain('ci-self-heal')
      expect(store.get(FILE), JSON.stringify(copy)).toEqual(file)
      expect(writes.count, JSON.stringify(copy)).toBe(0)
    }
  })

  it('the cooldown of one retired rule is not read as the other one\'s', () => {
    const file = { schemaVersion: 1, rules: [], overrides: { 'codex-routing': { enabled: true, cooldownMs: 60000, fireCount: 1 } } }
    store.set(FILE, structuredClone(file))
    loadRules()
    expect(store.get(FILE)).toEqual(file)
    expect(writes.count).toBe(0)
  })
})
