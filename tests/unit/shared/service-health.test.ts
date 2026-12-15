import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInitialHealth, computeThroughput, SERVICE_LOG_CAP } from '../../../src/shared/service-health'
import type { ThroughputSample } from '../../../src/shared/service-health'
import { IPC } from '../../../src/shared/ipc-channels'

describe('service-health', () => {
  it('createInitialHealth returns a starting record on the host the caller states', () => {
    const h = createInitialHealth('hooks', 'Hooks gateway', 'utility-process')
    expect(h.id).toBe('hooks')
    expect(h.state).toBe('starting')
    expect(h.host).toBe('utility-process')
    expect(h.inFlight).toBe(0)
    expect(h.restartCount).toBe(0)
    expect(h.throughputPerSec).toBe(0)
    expect(h.mainLoopStallsLastMin).toBe(0)
  })
  it('a new row is never handed a fallback host it did not state', () => {
    // The old default called every new row an in-process fallback, so a
    // service that had never fallen back read as one.
    for (const host of ['utility-process', 'in-process', 'helper'] as const) {
      expect(createInitialHealth('x', 'X', host).host).toBe(host)
    }
    expect(createInitialHealth('hooks', 'Hooks gateway', 'in-process-fallback').host).toBe('in-process-fallback')
  })
  it('a new row carries no measured figures until something measures it', () => {
    expect('measured' in createInitialHealth('x', 'X', 'in-process')).toBe(false)
  })
  it('defines the service-health IPC channels', () => {
    expect(IPC.SERVICE_HEALTH_GET).toBe('serviceHealth:get')
    expect(IPC.SERVICE_HEALTH_UPDATE).toBe('serviceHealth:update')
    expect(IPC.SERVICE_RESTART).toBe('serviceHealth:restart')
  })
})

// The Services event log keeps its newest lines under one cap. It was written
// out in five places (the hooks and logging supervisors, the registry's merged
// tail, the MCP server's keeper, the session helper's manager); it is one now.
describe('the Services log cap is defined once', () => {
  it('is the 200 lines the panel always kept', () => {
    expect(SERVICE_LOG_CAP).toBe(200)
  })

  const KEEPERS = [
    'src/main/services/service-supervisor.ts',
    'src/main/logging/log-supervisor.ts',
    'src/main/services/service-registry.ts',
    'src/main/services/mcp-relaunch.ts',
    'src/main/session-helper/manager.ts',
  ]
  for (const file of KEEPERS) {
    it(`${file} takes it from service-health, with no cap of its own`, () => {
      const src = readFileSync(resolve(__dirname, '../../..', file), 'utf8')
      expect(src, 'uses the shared cap').toMatch(/\bSERVICE_LOG_CAP\b/)
      expect(src, 'no cap of its own').not.toMatch(/\b(?:MCP_|ROW_)?LOG_CAP\s*=\s*\d/)
    })
  }
})

describe('computeThroughput', () => {
  const s = (eventsTotal: number, ts: number): ThroughputSample => ({ eventsTotal, ts })
  const cases: Array<{ name: string; prev: ThroughputSample | null; next: ThroughputSample; want: number }> = [
    { name: 'no prior sample -> 0 (cannot know a rate on the first beat)', prev: null, next: s(10, 1000), want: 0 },
    { name: '10 events over 1s -> 10/s', prev: s(0, 0), next: s(10, 1000), want: 10 },
    { name: '5 events over 2s -> 2.5/s', prev: s(0, 0), next: s(5, 2000), want: 2.5 },
    { name: '1 event over 3s -> 0.3/s (rounded 1dp)', prev: s(0, 0), next: s(1, 3000), want: 0.3 },
    { name: 'idle (counter unchanged) -> 0', prev: s(42, 1000), next: s(42, 2000), want: 0 },
    { name: 'same ts (div-by-0 guard) -> 0', prev: s(0, 1000), next: s(10, 1000), want: 0 },
    { name: 'ts went backwards -> 0', prev: s(0, 2000), next: s(10, 1000), want: 0 },
    { name: 'counter reset (restart) -> 0, never negative', prev: s(100, 0), next: s(5, 1000), want: 0 },
    { name: 'sub-second interval scales up: 3 events over 500ms -> 6/s', prev: s(0, 0), next: s(3, 500), want: 6 },
  ]
  for (const c of cases) {
    it(c.name, () => { expect(computeThroughput(c.prev, c.next)).toBe(c.want) })
  }
})
