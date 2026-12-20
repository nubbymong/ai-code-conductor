// @vitest-environment jsdom
// 2.1.3-beta.40 (FRZ40 PR 4): Services, Advanced lists the week under Freezes
// today: the same table (Cause, Times, Length), a New mark on a cause the week
// before did not have, and one Copy that puts the rows on the clipboard and
// nothing else. No week, no section. No new colour and no sentence; the cause
// is data (a base name, a word), and the section is named for a screen reader
// and reached by keyboard as Freezes today is.
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, WeekRow } from '../../../src/shared/service-health'
import { AdvancedColumn } from '../../../src/renderer/components/services/ServicesParts'
import { weekLengthText, weekCopyText } from '../../../src/renderer/components/services/servicesModel'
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

function render(snap: DiagnosticsSnapshot, onCopyText?: (t: string) => void): HTMLElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(<AdvancedColumn snap={snap} lines={[]} scope={null} sessionName={(id) => id} onCopyText={onCopyText} />))
  return host
}

const T = new Date(2026, 11, 17, 14, 5, 0).getTime()
const base: DiagnosticsSnapshot = { capturedAt: T, services: [], log: [] }
const WEEK: WeekRow[] = [
  { cause: 'readFileSync of settings.json from tick', times: 13, ms: 178_000 },
  { cause: 'readFileSync of settings.json, no stack', times: 2, ms: 56_000, isNew: true },
  { cause: 'start of git.exe from runGit', times: 1, ms: 37_300, isNew: true },
  { cause: 'Not tracked', times: 4, ms: 5_900 },
  { cause: 'Utility tokenomics CPU', times: 7, ms: 7 * 3_600_000 },
]
const FROZE = { at: T - 60_000, ms: 8_800, kind: 'main' as const, what: 'ipc session:save', short: 'ipc session:save', report: 'r2' }

describe('This week', () => {
  it('the table: Cause, Times, Length, in the order main sent them', () => {
    const c = render({ ...base, week: WEEK })
    const sec = c.querySelector('[data-testid="services-week"]')!
    expect(sec).not.toBeNull()
    const head = [...sec.querySelectorAll('.svc-th span')].map((s) => s.textContent)
    expect(head).toEqual(['Cause', 'Times', 'Length'])
    const rows = [...sec.querySelectorAll('.svc-tr:not(.svc-th)')].map((r) => [...r.querySelectorAll('[data-cell]')].map((s) => s.textContent))
    expect(rows).toEqual([
      ['readFileSync of settings.json from tick', '13', '2m 58s'],
      ['readFileSync of settings.json, no stack', '2', '56s'],
      ['start of git.exe from runGit', '1', '37s'],
      ['Not tracked', '4', '5.9s'],
      ['Utility tokenomics CPU', '7', '7h'],
    ])
    expect(sentencesIn(sec)).toEqual([])
  })

  it('a New mark on a cause the week before did not have, and only there', () => {
    const c = render({ ...base, week: WEEK })
    const marked = [...c.querySelectorAll('[data-testid="services-week"] .svc-tr[data-new]')].map((r) => r.querySelector('[data-cell]')!.textContent)
    expect(marked).toEqual(['readFileSync of settings.json, no stack', 'start of git.exe from runGit'])
    expect(c.querySelectorAll('[data-testid="services-week"] [data-new-mark]')).toHaveLength(2)
    expect(c.querySelector('[data-new-mark]')!.textContent).toBe('New')
  })

  it('under Freezes today and above the event log', () => {
    const c = render({ ...base, freezes: [FROZE], week: WEEK })
    const order = [...c.querySelectorAll('section')].map((s) => s.getAttribute('aria-label'))
    expect(order).toEqual(['Freezes today', 'This week', 'Event log'])
  })

  it('without freezes today the week still shows; with no week (a stable build, or none), no section', () => {
    expect(render({ ...base, week: WEEK }).querySelector('[data-testid="services-week"]')).not.toBeNull()
    act(() => root?.unmount())
    host?.remove()
    expect(render(base).querySelector('[data-testid="services-week"]')).toBeNull()
    act(() => root?.unmount())
    host?.remove()
    expect(render({ ...base, week: [] }).querySelector('[data-testid="services-week"]')).toBeNull()
  })

  it('Copy puts the rows on the clipboard and nothing else: one line a row, tab between the cells', () => {
    const copy = vi.fn()
    const c = render({ ...base, freezes: [FROZE], week: WEEK, raise: ['Not tracked'] }, copy)
    const btn = c.querySelector('[data-testid="services-week"] button')! as HTMLButtonElement
    expect(btn.textContent).toBe('Copy')
    act(() => btn.click())
    expect(copy).toHaveBeenCalledTimes(1)
    const text = copy.mock.calls[0][0] as string
    expect(text).toBe([
      'readFileSync of settings.json from tick\t13\t2m 58s',
      'readFileSync of settings.json, no stack\t2\t56s\tNew',
      'start of git.exe from runGit\t1\t37s\tNew',
      'Not tracked\t4\t5.9s',
      'Utility tokenomics CPU\t7\t7h',
    ].join('\n'))
    // Nothing of today's freezes, the log or the raise in it.
    for (const stray of ['ipc session:save', 'Freezes', 'Event log', '8.8s']) expect(text).not.toContain(stray)
    expect(weekCopyText(WEEK)).toBe(text)
  })

  it('no Copy where nothing could take it', () => {
    const c = render({ ...base, week: WEEK })
    expect(c.querySelector('[data-testid="services-week"] button')).toBeNull()
  })

  it('named for a screen reader and reached by keyboard: a section, a table, a real button', () => {
    const c = render({ ...base, week: WEEK }, () => {})
    const sec = c.querySelector('section[aria-label="This week"]')!
    expect(sec).not.toBeNull()
    expect(sec.querySelector('[role="table"][aria-label="This week"]')).not.toBeNull()
    expect(sec.querySelectorAll('[role="row"]')).toHaveLength(WEEK.length + 1)
    const btn = sec.querySelector('button')!
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.getAttribute('aria-label')).toBe('Copy this week')
    expect(btn.tabIndex).toBeGreaterThanOrEqual(0)
    // The cause carries its whole text as the hover title, as In flight does.
    expect(sec.querySelector('[data-cell]')!.getAttribute('title')).toBe(WEEK[0].cause)
  })

  // #827: the row of a cause that raised the title bar is marked, so the eye finds it when Services opens from the mark. It stays
  // marked for as long as the cause is raised (the snapshot's raise, the one list), seen or not; it has no sentence and no colour of
  // its own, and a name for whoever cannot tell the amber.
  it('a raised cause\'s row carries a mark with a name, and only that row does; with none raised nothing is marked', () => {
    const c = render({ ...base, week: WEEK, raise: ['Not tracked', 'Utility tokenomics CPU'] })
    const sec = c.querySelector('[data-testid="services-week"]')!
    const rows = [...sec.querySelectorAll('.svc-tr:not(.svc-th)')]
    expect(rows.filter((r) => r.hasAttribute('data-raised')).map((r) => r.querySelector('[data-cell]')!.textContent)).toEqual(['Not tracked', 'Utility tokenomics CPU'])
    const marks = [...sec.querySelectorAll('[data-raised-mark]')]
    expect(marks).toHaveLength(2)
    for (const m of marks) {
      expect(m.closest('[data-raised]')).not.toBeNull()
      expect(m.getAttribute('role')).toBe('img')
      expect(m.getAttribute('aria-label')).toBe('Slow')
      expect(m.textContent).toBe('')
    }
    // The amber figure the table already has stays on the length of the same rows.
    expect([...sec.querySelectorAll('[data-hot]')].map((e) => e.textContent)).toEqual(['5.9s', '7h'])
    expect(sentencesIn(sec)).toEqual([])
    act(() => root?.unmount())
    host?.remove()
    const none = render({ ...base, week: WEEK })
    expect(none.querySelector('[data-raised], [data-raised-mark]')).toBeNull()
  })

  it('a raise that names no row of the week marks no row', () => {
    const c = render({ ...base, week: WEEK, raise: ['a cause that is not listed'] })
    expect(c.querySelector('[data-raised], [data-raised-mark], [data-hot]')).toBeNull()
  })

  it('no new colour: only the marks Freezes today has', () => {
    const c = render({ ...base, week: WEEK })
    const sec = c.querySelector('[data-testid="services-week"]')!
    const attrs = new Set<string>()
    for (const el of sec.querySelectorAll('*')) for (const a of el.getAttributeNames()) if (a.startsWith('data-')) attrs.add(a)
    // Only these data marks exist; none is a tone of its own.
    expect([...attrs].sort()).toEqual(['data-cell', 'data-new', 'data-new-mark', 'data-reason'])
    expect(sec.querySelector('[data-tone], [data-hot]')).toBeNull()
    // The hot mark the table already has is on the length of a cause that raised the bar, and only there.
    const hot = render({ ...base, week: WEEK, raise: ['Not tracked', 'Utility tokenomics CPU'] }).querySelectorAll('[data-testid="services-week"] [data-hot]')
    expect([...hot].map((e) => e.textContent)).toEqual(['5.9s', '7h'])
    // A raised cause adds the row's mark and its dot, and nothing that is a tone.
    const raisedAttrs = new Set<string>()
    for (const el of host!.querySelector('[data-testid="services-week"]')!.querySelectorAll('*')) for (const a of el.getAttributeNames()) if (a.startsWith('data-')) raisedAttrs.add(a)
    expect([...raisedAttrs].sort()).toEqual(['data-cell', 'data-hot', 'data-new', 'data-new-mark', 'data-raised', 'data-raised-mark', 'data-reason'])
  })
})

describe('the length of a week row', () => {
  it('tenths under 10 s, seconds under a minute, minutes and seconds under an hour, then hours', () => {
    expect(weekLengthText(5_900)).toBe('5.9s')
    expect(weekLengthText(9_960)).toBe('10s')
    expect(weekLengthText(56_000)).toBe('56s')
    expect(weekLengthText(60_000)).toBe('1m')
    expect(weekLengthText(178_000)).toBe('2m 58s')
    expect(weekLengthText(3_540_000)).toBe('59m')
    expect(weekLengthText(3_600_000)).toBe('1h')
    expect(weekLengthText(7 * 3_600_000)).toBe('7h')
    expect(weekLengthText(30 * 3_600_000 + 15 * 60_000)).toBe('1d 6h')
    expect(weekLengthText(-5)).toBe('0.0s')
  })
})
