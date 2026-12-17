// @vitest-environment jsdom
// beta.34 freeze tracking, item 5: Services Advanced lists today's freezes in
// its own table style (time, length, what was in flight), newest first, with
// stand-in data; no list (a stable build, or none today), no section. The
// words pass the no-sentence check: what was in flight is data.
//
// Fix round (review MINOR 5): the cell shows the entry's short form (the
// operations in flight, else the slowest that overlapped, else Not tracked),
// never the [jank] line's label with its sentence fragments; that stays in
// the hover title and the Copy report text.
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { AdvancedColumn } from '../../../src/renderer/components/services/ServicesParts'
import { freezeLengthText, freezesCopyText } from '../../../src/renderer/components/services/servicesModel'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'
import { sentencesIn } from './no-sentence-harness'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLElement | null = null
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(snap: DiagnosticsSnapshot, onCopyText?: (text: string) => void): HTMLElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(<AdvancedColumn snap={snap} lines={[]} scope={null} sessionName={(id) => id} onCopyText={onCopyText} />))
  return host
}

const T = new Date(2026, 11, 10, 14, 5, 0).getTime()
const base: DiagnosticsSnapshot = { capturedAt: T, services: [], log: [] }

describe('Freezes today', () => {
  it('newest first: time, length, in flight; a window freeze reads Window', () => {
    const c = render({
      ...base,
      freezes: [
        { at: T - 3_600_000, ms: 2_400, kind: 'main', what: 'start of tool.exe', short: 'start of tool.exe', report: 'r1' },
        { at: T - 60_000, ms: 8_800, kind: 'main', what: 'ipc session:save; no IPC call had begun before it', short: 'ipc session:save', report: 'r2' },
        { at: T - 50_000, ms: 3_100, kind: 'main', what: 'tick (no tracked app operation in flight)', short: 'Not tracked', report: 'r4' },
        { at: T - 30_000, ms: 6_000, kind: 'window', what: 'the window (its page did not answer)', short: 'Window', report: 'r3' },
      ],
    })
    const sec = c.querySelector('[data-testid="services-freezes"]')!
    expect(sec).not.toBeNull()
    const rows = [...sec.querySelectorAll('.svc-tr:not(.svc-th)')].map((r) => [...r.querySelectorAll('span')].map((s) => s.textContent))
    expect(rows).toEqual([
      ['14:04', '6.0s', 'Window'],
      ['14:04', '3.1s', 'Not tracked'],
      ['14:04', '8.8s', 'ipc session:save'],
      ['13:05', '2.4s', 'start of tool.exe'],
    ])
    // No fragment of the log line's wording in any cell.
    expect(sec.textContent).not.toMatch(/;|no IPC call|no tracked app operation|overlapping/)
    expect(sec.querySelectorAll('[data-hot]')).toHaveLength(2)
    expect(sentencesIn(sec)).toEqual([])
  })

  it('no list, or an empty one: no section', () => {
    expect(render(base).querySelector('[data-testid="services-freezes"]')).toBeNull()
    act(() => root?.unmount())
    host?.remove()
    expect(render({ ...base, freezes: [] }).querySelector('[data-testid="services-freezes"]')).toBeNull()
  })

  describe('Copy report (a freeze has no toast, so this is where its report is)', () => {
    const list = [
      { at: T - 3_600_000, ms: 2_400, kind: 'main' as const, what: 'start of tool.exe', short: 'start of tool.exe', report: 'report of the earlier freeze' },
      { at: T - 60_000, ms: 8_800, kind: 'main' as const, what: 'ipc session:save', short: 'ipc session:save', report: 'report of the later freeze' },
    ]

    it('one Copy report in the header puts the listed reports on the clipboard, newest first as listed, and nothing else', () => {
      const copied: string[] = []
      const c = render({ ...base, freezes: list }, (t) => copied.push(t))
      const btn = c.querySelector('[data-testid="services-freezes"] .svc-label > button') as HTMLButtonElement
      expect(btn.textContent).toBe('Copy report')
      expect(btn.getAttribute('aria-label')).toBe('Copy freeze report')
      expect(btn.getAttribute('data-testid')).toBe('services-freezes-copy')
      act(() => btn.click())
      expect(copied).toEqual(['report of the later freeze\n\nreport of the earlier freeze'])
    })

    it('no way to copy given, none is drawn', () => {
      const c = render({ ...base, freezes: list })
      expect(c.querySelector('[data-testid="services-freezes-copy"]')).toBeNull()
    })

    it('the text is the reports alone, newest first, an empty one left out', () => {
      expect(freezesCopyText(list)).toBe('report of the later freeze\n\nreport of the earlier freeze')
      expect(freezesCopyText([...list, { ...list[0], report: '' }])).toBe('report of the later freeze\n\nreport of the earlier freeze')
      expect(freezesCopyText([])).toBe('')
    })

    it('the section header is not a sentence', () => {
      const c = render({ ...base, freezes: list }, () => {})
      expect(sentencesIn(c.querySelector('[data-testid="services-freezes"]')!)).toEqual([])
    })
  })

  it('the Length column is as wide as This week\'s, so its header is not cut', () => {
    const frz = /\.svc-tbl--frz \.svc-tr \{ grid-template-columns: (\d+)px (\d+)px minmax/.exec(SERVICES_CSS)
    const wk = /\.svc-tbl--wk \.svc-tr \{ grid-template-columns: minmax\(0, 1fr\) (\d+)px (\d+)px/.exec(SERVICES_CSS)
    expect(frz).not.toBeNull()
    expect(wk).not.toBeNull()
    expect(Number(frz![2])).toBeGreaterThanOrEqual(Number(wk![2]))
  })

  it('a length: tenths under 10 s, then whole units', () => {
    expect(freezeLengthText(8_800)).toBe('8.8s')
    // Rounded first, then the form chosen: 9.96 s reads as 10 s does.
    expect(freezeLengthText(9_960)).toBe('10s')
    expect(freezeLengthText(10_000)).toBe('10s')
    expect(freezeLengthText(9_940)).toBe('9.9s')
    expect(freezeLengthText(12_400)).toBe('12s')
    expect(freezeLengthText(95_000)).toBe('1m')
  })
})
