// beta.34 freeze tracking, item 5: "Froze N s" in the active tab's own toast,
// with one action, Copy report, for a new freeze of 5 s or more (stand-in
// snapshots; the tab toast's store is a stand-in that keeps what it is given).
// A stable build's snapshot has no list, so nothing is ever said there.
import { describe, it, expect, beforeEach } from 'vitest'
import type { DiagnosticsSnapshot, FreezeEntry } from '../../../src/shared/service-health'
import type { TabNoticeInput } from '../../../src/renderer/stores/pasteHintStore'
import { sayNewFreezes, frozeText, FREEZE_TOAST_ORIGIN, FREEZE_WORDS, _resetFreezeToastForTest } from '../../../src/renderer/lib/freeze-toast'

const NOW = 1_800_000_000_000
const fz = (at: number, ms: number, kind: FreezeEntry['kind'] = 'main'): FreezeEntry => ({ at, ms, kind, what: 'ipc session:save', report: `report ${at}` })
const snap = (freezes?: FreezeEntry[], capturedAt = NOW): DiagnosticsSnapshot => ({ capturedAt, services: [], log: [], ...(freezes ? { freezes } : {}) })

let given: Array<{ id: string; n: TabNoticeInput }>
let copied: string[]
let active: string | null
const deps = () => ({ activeSessionId: () => active, notify: (id: string, n: TabNoticeInput) => { given.push({ id, n }) }, copy: (t: string) => { copied.push(t) } })

beforeEach(() => {
  _resetFreezeToastForTest()
  given = []
  copied = []
  active = 'tab-1'
})

describe('Froze N s', () => {
  it('a new freeze of 5 s or more is said once, in the active tab, with Copy report', () => {
    expect(sayNewFreezes(snap([fz(NOW - 20_000, 8_800)]), deps())).toBe(1)
    expect(given).toHaveLength(1)
    expect(given[0].id).toBe('tab-1')
    expect(given[0].n).toMatchObject({ text: 'Froze 9 s', origin: FREEZE_TOAST_ORIGIN, untilSeen: true })
    expect(given[0].n.action?.label).toBe(FREEZE_WORDS.copy)
    given[0].n.action!.run()
    expect(copied).toEqual([`report ${NOW - 20_000}`])
    // The next push carries it again: not said twice.
    expect(sayNewFreezes(snap([fz(NOW - 20_000, 8_800)]), deps())).toBe(0)
  })

  it('under 5 s, or ended long before (read back from earlier today): not said', () => {
    expect(sayNewFreezes(snap([fz(NOW - 10_000, 3_000), fz(NOW - 3_600_000, 9_000)]), deps())).toBe(0)
    expect(given).toEqual([])
  })

  it('a stable build (no list), no snapshot, or no tab open: nothing', () => {
    expect(sayNewFreezes(snap(), deps())).toBe(0)
    expect(sayNewFreezes(null, deps())).toBe(0)
    active = null
    expect(sayNewFreezes(snap([fz(NOW - 5_000, 6_000)]), deps())).toBe(0)
    expect(given).toEqual([])
  })

  it('the words: whole seconds, never 0', () => {
    expect(frozeText(5_000)).toBe('Froze 5 s')
    expect(frozeText(12_400)).toBe('Froze 12 s')
    expect(frozeText(200)).toBe('Froze 1 s')
  })
})
