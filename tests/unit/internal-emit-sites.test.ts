// tests/unit/internal-emit-sites.test.ts
import { describe, it, expect, vi } from 'vitest'
const emitted: any[] = []
vi.mock('../../src/main/internal-events', () => ({ emitInternal: (e: string, p: any) => emitted.push({ e, p }) }))
const emitters = await import('../../src/main/channel-emitters')
const { emitPrMerged, emitTokenomicsAnomaly, emitMemoryAdded } = emitters

describe('channel-emitters', () => {
  it('each emitter forwards a well-shaped internal event', () => {
    emitPrMerged({ repo: 'a/b', number: 48, branch: 'main' })
    emitTokenomicsAnomaly({ sessionId: 's', sessionLabel: 'S', headroom: 5, spendDelta: 1, baseline: 0.5 })
    emitMemoryAdded({ project: 'p', projectPath: '/p', entryTitle: 't', entryBody: 'b' })
    expect(emitted.map(x => x.e)).toEqual(['pr:merged', 'tokenomics:anomaly', 'memory:added'])
    expect(emitted[0].p).toEqual({ repo: 'a/b', number: 48, branch: 'main' })
  })

  // A failed workflow run's event fed only the built-in CI Self-Heal rule,
  // which is gone.
  it('has no emitter for a failed run', () => {
    expect(Object.keys(emitters).filter((k) => /ci.*fail|run.*fail/i.test(k))).toEqual([])
  })

  // A finished Codex review's event fed only the
  // built-in Codex Routing rule, which could never fire and was removed.
  // Only emitters whose name holds both Codex and a review are checked, so an
  // emitter added later for something else, a canvas or Claude review among
  // them, does not turn this red.
  it('has no emitter for a finished Codex review', () => {
    expect(Object.keys(emitters).filter((k) => /codex.*review|review.*codex/i.test(k))).toEqual([])
  })
})
