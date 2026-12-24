// @vitest-environment jsdom
// 2.1.3-beta.40 (FRZ40 PR 4), as Services v2 has it (#850, 2.1.3-beta.43): the
// week is one line, the week's own total (Times, Length) and one Copy that puts
// the week's rows and then each of today's freezes with its report on the
// clipboard. No new colour and no sentence; a cause is data (a base name, a
// word), and the line is named for a screen reader and can take focus.
import { describe, it, expect, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, WeekRow } from '../../../src/shared/service-health'
import { WeekLine } from '../../../src/renderer/components/services/ServicesParts'
import { freezesCopyText, weekLengthText, weekCopyText } from '../../../src/renderer/components/services/servicesModel'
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

const T = new Date(2026, 11, 17, 14, 5, 0).getTime()
const base: DiagnosticsSnapshot = { capturedAt: T, services: [] }
const WEEK: WeekRow[] = [
  { cause: 'readFileSync of settings.json from tick', times: 13, ms: 178_000 },
  { cause: 'readFileSync of settings.json, no stack', times: 2, ms: 56_000, isNew: true },
  { cause: 'start of git.exe from runGit', times: 1, ms: 37_300, isNew: true },
  { cause: 'Not tracked', times: 4, ms: 5_900 },
  { cause: 'Utility tokenomics CPU', times: 7, ms: 7 * 3_600_000, sinceStart: true },
]
const FROZE = { at: T - 60_000, ms: 8_800, kind: 'main' as const, report: 'r2' }

// Services v2 (#850): the week is one line, the week's own total (Times, Length) and one Copy that carries the week's
// rows and then each of today's freezes with its report, the two texts the two tables had.
describe('the week in one line', () => {
  function line(snap: DiagnosticsSnapshot | null, onCopyText?: (t: string) => void): HTMLElement {
    act(() => root?.unmount())
    host?.remove()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => root!.render(<WeekLine snap={snap} onCopyText={onCopyText} />))
    return host.querySelector('[data-testid="services-week"]') as HTMLElement
  }
  const cells = (el: HTMLElement) => [...el.querySelectorAll('.svc-kv-i')].map((x) => {
    const v = x.querySelector('.svc-v')!
    return [x.querySelector('.svc-k')!.textContent, v.textContent, v.hasAttribute('data-hot')]
  })
  const copy = (el: HTMLElement) => el.querySelector('button') as HTMLButtonElement
  const TOTAL = { times: 16, ms: 202_000 }
  const TODAY = [FROZE, { ...FROZE, at: T - 30_000, report: 'r3' }]

  it('This week, then the total main counted, never the rows\'; the length amber when there was one', () => {
    const el = line({ ...base, week: WEEK, weekTotal: TOTAL })
    expect(el.querySelector('.svc-use-l')!.textContent).toBe('This week')
    expect(cells(el)).toEqual([['Times', '16', false], ['Length', '3m 22s', true]])
    expect(sentencesIn(el)).toEqual([])
  })

  it('nothing: 0 and 0s, not amber, and Copy is off', () => {
    const el = line({ ...base, weekTotal: { times: 0, ms: 0 } }, vi.fn())
    expect(cells(el)).toEqual([['Times', '0', false], ['Length', '0s', false]])
    expect(copy(el).disabled).toBe(true)
  })

  it('empty places while it is read, a dash when it could not be read', () => {
    expect(cells(line(null))).toEqual([['Times', '', false], ['Length', '', false]])
    expect(cells(line(base))).toEqual([['Times', '', false], ['Length', '', false]])
    expect(cells(line({ ...base, weekTotal: null }))).toEqual([['Times', '-', false], ['Length', '-', false]])
  })

  it('Copy gives the causes, then each of today\'s freezes with its report, newest first', () => {
    const press = (snap: DiagnosticsSnapshot) => {
      const onCopy = vi.fn()
      const button = copy(line(snap, onCopy))
      act(() => { button.click() })
      return onCopy.mock.calls.map((c) => c[0])
    }
    expect(press({ ...base, week: WEEK, freezes: TODAY, weekTotal: TOTAL })).toEqual([`${weekCopyText(WEEK)}\n\nr3\n\nr2`])
    expect(press({ ...base, week: WEEK, weekTotal: TOTAL })).toEqual([weekCopyText(WEEK)])
    expect(press({ ...base, freezes: TODAY })).toEqual(['r3\n\nr2'])
  })

  it('named for a screen reader, can be given focus, and Copy is a real button', () => {
    const el = line({ ...base, week: WEEK, weekTotal: TOTAL }, vi.fn())
    expect(el.getAttribute('role')).toBe('group')
    expect(el.getAttribute('aria-label')).toBe('This week')
    expect(el.getAttribute('tabindex')).toBe('-1')
    expect(copy(el).getAttribute('type')).toBe('button')
    expect(copy(el).getAttribute('aria-label')).toBe('Copy this week')
    expect(copy(el).textContent).toBe('Copy')
    expect(line({ ...base, week: WEEK }).querySelector('button')).toBeNull()
  })
})

describe('the two texts the line\'s Copy joins', () => {
  it('the rows: one line a row, a tab between the cells, New where the cause is new, since when for a background process, and nothing else', () => {
    expect(weekCopyText(WEEK)).toBe([
      'readFileSync of settings.json from tick\t13\t2m 58s',
      'readFileSync of settings.json, no stack\t2\t56s\tNew',
      'start of git.exe from runGit\t1\t37s\tNew',
      'Not tracked\t4\t5.9s',
      'Utility tokenomics CPU\t7\t7h\tsince the app started',
    ].join('\n'))
    expect(weekCopyText([])).toBe('')
  })

  it('today\'s freezes: the reports alone, newest first, an empty one left out', () => {
    const list = [{ report: 'report of the earlier freeze' }, { report: 'report of the later freeze' }]
    expect(freezesCopyText(list)).toBe('report of the later freeze\n\nreport of the earlier freeze')
    expect(freezesCopyText([...list, { report: '' }])).toBe('report of the later freeze\n\nreport of the earlier freeze')
    expect(freezesCopyText([])).toBe('')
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
