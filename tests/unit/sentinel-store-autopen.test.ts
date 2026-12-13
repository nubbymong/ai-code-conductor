/**
 * sentinel-store-autopen.test.ts
 *
 * 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): Sentinel never opens itself. Before, the store
 * opened the panel once when an analysis completed with open findings (spec
 * section 6, the "Auto-open findings panel" setting, on by default). Now a
 * state push is the mirror only, at start-up and after every check, whatever
 * a stored "Auto-open" says; the overlay opens on a press alone: the
 * Sentinel part (setPanelOpen) or an assistant's mark (openAt, its row open).
 * We call the store directly: no IPC needed.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import type { SentinelStateSnapshot, SentinelFinding } from '../../src/shared/sentinel-types'
import { SENTINEL_PROVIDERS } from '../../src/shared/sentinel-types'
import { useSentinelStore } from '../../src/renderer/stores/sentinelStore'
import { useSettingsStore } from '../../src/renderer/stores/settingsStore'

function makeSnap(overrides: Partial<SentinelStateSnapshot> = {}): SentinelStateSnapshot {
  return {
    lastSeenCcVersion: null,
    analyzing: false,
    lastAnalysisAt: null,
    lastAnalysisError: null,
    findings: [],
    ...overrides,
  }
}

function openFinding(id = 'f1', severity: SentinelFinding['severity'] = 'high'): SentinelFinding {
  return { id, kind: 'compat', severity, title: 'Test finding', evidence: 'test', status: 'open', createdAt: 1 }
}

beforeEach(() => {
  useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
})

describe('Sentinel never opens itself (2.1.3-beta.36)', () => {
  it('an analysis that completes with open findings, breaking ones included, opens nothing', () => {
    useSentinelStore.setState({ snap: makeSnap({ analyzing: true }) })
    const next = makeSnap({ analyzing: false, lastAnalysisAt: 1_000_000, findings: [openFinding('a'), openFinding('b', 'warn')] })
    useSentinelStore.getState().applyUpdate(next)
    const s = useSentinelStore.getState()
    expect(s.panelOpen).toBe(false)
    expect(s.focus).toBeNull()
    expect(s.snap).toBe(next)
  })

  it('the first push at start-up opens nothing, nor does a stored Auto-open that is on', () => {
    // A value an older build saved: it is ignored.
    useSettingsStore.getState().hydrate({ ...useSettingsStore.getState().settings, sentinelAutoOpen: true } as never)
    for (const at of [null, 1, 2, 3]) {
      useSentinelStore.getState().applyUpdate(makeSnap({ lastAnalysisAt: at, findings: [openFinding()] }))
      expect(useSentinelStore.getState().panelOpen).toBe(false)
    }
  })

  it('a press on the part opens and closes it; closing forgets the row asked for', () => {
    useSentinelStore.getState().setPanelOpen(true)
    expect(useSentinelStore.getState()).toMatchObject({ panelOpen: true, focus: null })
    useSentinelStore.getState().openAt(SENTINEL_PROVIDERS[0])
    expect(useSentinelStore.getState().focus).toMatchObject({ harness: SENTINEL_PROVIDERS[0] })
    useSentinelStore.getState().setPanelOpen(false)
    expect(useSentinelStore.getState()).toMatchObject({ panelOpen: false, focus: null })
  })

  it("a press on an assistant's mark opens it at that assistant's row, and each press asks again", () => {
    const h = SENTINEL_PROVIDERS[0]
    useSentinelStore.getState().openAt(h)
    const first = useSentinelStore.getState().focus
    expect(useSentinelStore.getState().panelOpen).toBe(true)
    expect(first?.harness).toBe(h)
    useSentinelStore.getState().openAt(h)
    expect(useSentinelStore.getState().focus?.seq).toBe((first?.seq ?? 0) + 1)
  })
})
