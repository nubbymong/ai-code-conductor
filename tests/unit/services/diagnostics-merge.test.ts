// The merged diagnostics snapshot: every source's row, the main-loop stall
// stamp, and no list of lines and no block of the terminals (#849: what the
// services said is the app log's, and the terminal watch writes its own lines).
// The merge is the service registry's (src/main/services/service-registry.ts);
// its rows and its restart routing are covered in service-registry.test.ts.
import { describe, it, expect } from 'vitest'
import { createServiceRegistry } from '../../../src/main/services/service-registry'
import type { ServiceRegistrySources, SupervisedService } from '../../../src/main/services/service-registry'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'

const supSnap: DiagnosticsSnapshot = {
  capturedAt: 10,
  services: [{ id: 'hooks', label: 'Hooks gateway', host: 'utility-process', state: 'listening',
    port: 1, pid: 2, startedAt: 0, inFlight: 0, eventsTotal: 0, dropsTotal: 0, throughputPerSec: 0,
    restartCount: 0, lastError: null, mainLoopStallsLastMin: 0, childLoopStallsLastMin: 0, lastHeartbeatAt: 0 }],
}

const supervisor = (snap: DiagnosticsSnapshot): SupervisedService => ({ getDiagnosticsSnapshot: () => snap, manualRestart: () => ({ ok: true }) })

/** The merged snapshot with the hooks supervisor given (null: hooks are off),
 *  nothing else running, and whatever else the test passes. */
function merged(hooks: SupervisedService | null, over: Partial<ServiceRegistrySources> = {}): DiagnosticsSnapshot {
  return createServiceRegistry({
    hooks: () => hooks,
    logging: () => null,
    tokenomics: () => null,
    watchdog: () => null,
    mcp: () => ({ running: false, port: 0 }),
    ...over,
  }).snapshot()
}

describe('merged diagnostics', () => {
  it('carries the rows of every source, and neither a list of lines nor a block of the terminals', () => {
    const logging: DiagnosticsSnapshot = { capturedAt: 1, services: [{ ...supSnap.services[0], id: 'logging', label: 'Transcripts', port: null }] }
    const out = merged(supervisor(supSnap), { logging: () => supervisor(logging) })
    expect(out.services.filter((s) => s.state === 'listening').map((s) => s.id)).toEqual(['hooks', 'logging'])
    expect('log' in out).toBe(false)
    expect('pty' in out).toBe(false)
  })

  it('serves a stopped hooks row when hooks are off', () => {
    const out = merged(null)
    expect(out.services[0].id).toBe('hooks')
    expect(out.services[0].state).toBe('stopped')
  })

  it('stamps the main-loop stall count onto every service (both delivery paths funnel here)', () => {
    // The loop-stall monitor singleton is never started in unit tests, so it
    // reports 0. What matters is that the stamp is the registry's: a row that
    // arrives carrying another figure leaves with the main loop's own, and so
    // does every row the registry writes itself. That is the "Jank m/c" main half.
    const stale: DiagnosticsSnapshot = { ...supSnap, services: [{ ...supSnap.services[0], mainLoopStallsLastMin: 7 }] }
    const out = merged(supervisor(stale))
    expect(out.services.length).toBeGreaterThan(1)
    for (const s of out.services) {
      expect(s.mainLoopStallsLastMin).toBe(0)
    }
  })
})
