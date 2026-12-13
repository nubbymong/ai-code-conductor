// 2.1.3-beta.37 (crash recovery phase 1, part 4, G7): the last run's hang is
// said once, in the tab on show, as the Froze toast is: main's own words and
// one action, Copy report. With no tab on show it waits, and is said in the
// first one. Stand-in snapshots; the tab toast's store is a stand-in that
// keeps what it is given. On a stable build too: main sends it there.
import { describe, it, expect, beforeEach } from 'vitest'
import type { DiagnosticsSnapshot, HangNotice } from '../../../src/shared/service-health'
import type { TabNoticeInput } from '../../../src/renderer/stores/pasteHintStore'
import { sayLastHang, HANG_TOAST_ORIGIN, _resetHangNoticeForTest } from '../../../src/renderer/lib/hang-notice'
import { FREEZE_WORDS } from '../../../src/renderer/lib/freeze-toast'

const NOW = 1_800_000_000_000
const HANG: HangNotice = { fromMs: NOW - 600_000, ms: 516_000, drives: ['F:'], text: 'Not responding 9 min from 01:54. F: did not answer.', report: 'the report' }
const snap = (hang?: HangNotice): DiagnosticsSnapshot => ({ capturedAt: NOW, services: [], log: [], ...(hang ? { hang } : {}) })

let given: Array<{ id: string; n: TabNoticeInput }>
let copied: string[]
let active: string | null
const deps = () => ({ activeSessionId: () => active, notify: (id: string, n: TabNoticeInput) => { given.push({ id, n }) }, copy: (t: string) => { copied.push(t) } })

beforeEach(() => {
  _resetHangNoticeForTest()
  given = []
  copied = []
  active = 'tab-1'
})

describe('the last run\'s hang', () => {
  it('is said once in the tab on show, in main\'s words, with Copy report', () => {
    expect(sayLastHang(snap(HANG), deps())).toBe(true)
    expect(given).toHaveLength(1)
    expect(given[0].id).toBe('tab-1')
    expect(given[0].n).toMatchObject({ text: HANG.text, tone: 'info', origin: HANG_TOAST_ORIGIN, untilSeen: true })
    expect(given[0].n.action?.label).toBe(FREEZE_WORDS.copy)
    expect(FREEZE_WORDS.copy).toBe('Copy report')
    given[0].n.action!.run()
    expect(copied).toEqual(['the report'])
    // The next push carries it again, and the tab changes: not said twice.
    active = 'tab-2'
    expect(sayLastHang(snap(HANG), deps())).toBe(false)
    expect(given).toHaveLength(1)
  })

  it('with no tab on show it waits, and is said in the first one', () => {
    active = null
    expect(sayLastHang(snap(HANG), deps())).toBe(false)
    expect(given).toEqual([])
    active = 'tab-9'
    expect(sayLastHang(snap(HANG), deps())).toBe(true)
    expect(given[0].id).toBe('tab-9')
  })

  it('a snapshot without one says nothing', () => {
    expect(sayLastHang(snap(), deps())).toBe(false)
    expect(sayLastHang(null, deps())).toBe(false)
    expect(given).toEqual([])
  })
})
