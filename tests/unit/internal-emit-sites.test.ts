// tests/unit/internal-emit-sites.test.ts
import { describe, it, expect, vi } from 'vitest'
const emitted: any[] = []
vi.mock('../../src/main/internal-events', () => ({ emitInternal: (e: string, p: any) => emitted.push({ e, p }) }))
const emitters = await import('../../src/main/channel-emitters')
const { emitPrMerged, emitCiFailed, emitTokenomicsAnomaly, emitMemoryAdded } = emitters

describe('channel-emitters', () => {
  it('each emitter forwards a well-shaped internal event', () => {
    emitPrMerged({ repo: 'a/b', number: 48, branch: 'main' })
    emitCiFailed({ sessionId: 's', prBranch: 'f', logTail: 'boom' })
    emitTokenomicsAnomaly({ sessionId: 's', sessionLabel: 'S', headroom: 5, spendDelta: 1, baseline: 0.5 })
    emitMemoryAdded({ project: 'p', projectPath: '/p', entryTitle: 't', entryBody: 'b' })
    expect(emitted.map(x => x.e)).toEqual(['pr:merged', 'ci:failed', 'tokenomics:anomaly', 'memory:added'])
    expect(emitted[0].p).toEqual({ repo: 'a/b', number: 48, branch: 'main' })
  })

  // nubbymong/aicc_planning#460: a finished Codex review's event fed only the
  // built-in Codex Routing rule, which could never fire and was removed.
  // Only emitters whose name holds both Codex and a review are checked, so an
  // emitter added later for something else, a canvas or Claude review among
  // them, does not turn this red.
  it('has no emitter for a finished Codex review', () => {
    expect(Object.keys(emitters).filter((k) => /codex.*review|review.*codex/i.test(k))).toEqual([])
  })
})
