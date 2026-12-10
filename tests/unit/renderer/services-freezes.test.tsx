// @vitest-environment jsdom
// beta.34 freeze tracking, item 5: Services Advanced lists today's freezes in
// its own table style (time, length, what was in flight), newest first, with
// stand-in data; no list (a stable build, or none today), no section. The
// words pass the no-sentence check: what was in flight is data.
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { AdvancedColumn } from '../../../src/renderer/components/services/ServicesParts'
import { freezeLengthText } from '../../../src/renderer/components/services/servicesModel'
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

function render(snap: DiagnosticsSnapshot): HTMLElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(<AdvancedColumn snap={snap} lines={[]} scope={null} sessionName={(id) => id} />))
  return host
}

const T = new Date(2026, 11, 10, 14, 5, 0).getTime()
const base: DiagnosticsSnapshot = { capturedAt: T, services: [], log: [] }

describe('Freezes today', () => {
  it('newest first: time, length, in flight; a window freeze reads Window', () => {
    const c = render({
      ...base,
      freezes: [
        { at: T - 3_600_000, ms: 2_400, kind: 'main', what: 'start of tool.exe', report: 'r1' },
        { at: T - 60_000, ms: 8_800, kind: 'main', what: 'ipc session:save; no IPC call had begun before it', report: 'r2' },
        { at: T - 30_000, ms: 6_000, kind: 'window', what: 'the window (its page did not answer)', report: 'r3' },
      ],
    })
    const sec = c.querySelector('[data-testid="services-freezes"]')!
    expect(sec).not.toBeNull()
    const rows = [...sec.querySelectorAll('.svc-tr:not(.svc-th)')].map((r) => [...r.querySelectorAll('span')].map((s) => s.textContent))
    expect(rows).toEqual([
      ['14:04', '6.0s', 'Window'],
      ['14:04', '8.8s', 'ipc session:save; no IPC call had begun before it'],
      ['13:05', '2.4s', 'start of tool.exe'],
    ])
    expect(sec.querySelectorAll('[data-hot]')).toHaveLength(2)
    expect(sentencesIn(sec)).toEqual([])
  })

  it('no list, or an empty one: no section', () => {
    expect(render(base).querySelector('[data-testid="services-freezes"]')).toBeNull()
    act(() => root?.unmount())
    host?.remove()
    expect(render({ ...base, freezes: [] }).querySelector('[data-testid="services-freezes"]')).toBeNull()
  })

  it('a length: tenths under 10 s, then whole units', () => {
    expect(freezeLengthText(8_800)).toBe('8.8s')
    expect(freezeLengthText(9_960)).toBe('10.0s')
    expect(freezeLengthText(12_400)).toBe('12s')
    expect(freezeLengthText(95_000)).toBe('1m')
  })
})
