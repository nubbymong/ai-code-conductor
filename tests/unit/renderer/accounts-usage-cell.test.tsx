// @vitest-environment jsdom
//
// The Accounts page's Usage cell (nubbymong/aicc_planning#499), carrying the
// Account usage card's behaviour over (#507 what is used, #509 readings, #510
// states, #511 per-model windows), with the neatness pass:
//  - label 44, bar at least 161, "N% used" in 68 (room for an estimate's
//    "~"), then the Resets column, 99 (item 4; #517; planning #518: the
//    reset is a column of its own, in the line's 12 px: the time from now,
//    "in 2h 14m", with the exact day and time as its tooltip);
//  - closed, every line has one shape (nubbymong/aicc_planning#517): the
//    account-wide windows and nothing under them; a per-model window at 90%
//    or more is named on the last of them, above its bar ("Opus 92% used"),
//    never in the Resets track (planning #518: every line keeps its reset),
//    an estimate's figures are marked "~"; open, every window, and every
//    note on the Usage read row;
//  - only a used-up window's "back" is coloured; a rate limit is quiet
//    (item 7); sizes 12 and 11, weights 400 and 500 (item 2).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ledgerItems, type LedgerItem } from '../../../src/renderer/components/accounts/ledger'
import {
  UsageCell, usageMoreRows, shownBuckets, hotModel, keptWindowAges, creditsCount, METER_COLS, MODEL_SHOWN_FROM, PARKED_SHORT_LINE, resetDayTime, resetText, resetTitle, type UsageCellProps,
} from '../../../src/renderer/components/accounts/UsageCell'
import { FormRow, NO_READING_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, codexCreditsText, creditsText } from '../../../src/renderer/components/accounts/usage-parts'
import { titleWhenCut } from '../../../src/renderer/components/rows/RowParts'
import { RESETS_PX } from '../../../src/renderer/components/accounts/layout'
import { DAY, HOUR, MIN, NOW, DEC, on, model, ownerSeed, troubleSeed, pid, rid, type Seed } from './fixtures/accounts-page-seeds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const itemOf = (s: Seed, name: string): LedgerItem => ledgerItems({ ...s, now: NOW }).find((i) => i.name === name)!
const props = (item: LedgerItem, over: Partial<UsageCellProps> = {}): UsageCellProps => ({
  item, now: NOW, sort: '5h', expanded: false, reading: false, nameOf: () => 'Work', onSignInAgain: vi.fn(), ...over,
})
function draw(p: UsageCellProps) {
  act(() => root.render(
    <div>
      <UsageCell {...p} />
      <div data-testid="more">{usageMoreRows(p).map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}</div>
    </div>,
  ))
}
const all = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const one = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const labels = () => all('accounts-window-label').map((e) => e.textContent)
// The pointer rests on an element whose text is (or is not) cut: jsdom has no
// layout, so the element's two widths are set, then the hover is dispatched.
function hoverCut(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth })
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth })
  act(() => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
}
// The figures are shown in the reader's own locale (usage-parts.tsx fmtMoney, the
// Account usage page's behaviour), so a test builds its expected text from the same
// Intl call: "US$37.60" here, "$37.60" on another locale, never a pasted literal.
const count = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n)
const money = (n: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n)

describe('the windows a line shows', () => {
  it('closed: the account-wide windows only, while no per-model window reaches 90%', () => {
    draw(props(itemOf(ownerSeed(), 'Work')))
    expect(labels()).toEqual(['5h', 'Weekly'])
  })

  // #517: a per-model window at 90% or more takes no line of its own, so a
  // closed line is 64 px whatever it says. Planning #518 gave the Resets
  // column a reset on every line, so the window is named in the last
  // account-wide line's bar track (a caption over its bar), not in its reset
  // track as beta.28 did.
  it('closed: a per-model window at 90% or more takes no line; the last account-wide line names it over its bar, and every line keeps its reset', () => {
    draw(props(itemOf(ownerSeed(), 'Lab')))
    // Two lines, four tracks each (label, bar, figure, reset): 8 cells, 20 px rows.
    expect(labels()).toEqual(['5h', 'Weekly'])
    const meters = one('accounts-meters')!
    expect(meters.className).toContain('auto-rows-[20px]')
    expect(meters.children).toHaveLength(8)
    // Each line's fourth cell is its own reset, the time from now.
    const resets = all('accounts-reset')
    expect(resets).toHaveLength(2)
    resets.forEach((r, i) => expect(meters.children[4 * i + 3]).toBe(r))
    const lab = ownerSeed().profiles.usage[pid('l4b')].buckets
    expect(resets.map((r) => r.textContent)).toEqual(['5h', 'Weekly'].map((l) => resetText(lab.find((b) => b.label === l)!, NOW, false)))
    expect(resets.map((r) => r.textContent)).toEqual(['in 3h 42m', 'in 1d 19h'])
    for (const r of resets) {
      expect(r.style.color).toBe('var(--text-secondary)')
      expect(r.querySelector('[data-testid^="accounts-model-hot"]')).toBeNull()
    }
    // The model is named once, in the warning colour, on the last line.
    const hot = all('accounts-model-hot')
    expect(hot).toHaveLength(1)
    expect(hot[0].textContent).toBe('Opus 92% used')
    expect(hot[0].style.color).toBe('var(--status-warning)')
    expect(hot[0].closest('[data-testid="accounts-reset"]')).toBeNull()
    expect(one('accounts-model-hot-name')!.textContent).toBe('Opus')
    expect(one('accounts-model-hot-figure')!.textContent).toBe(' 92% used')
    // In that line's bar track (the second cell), over the line's own bar; the first line's bar stands alone.
    expect(meters.children[1]).toBe(all('accounts-bar')[0])
    expect(meters.children[5].contains(hot[0])).toBe(true)
    expect(meters.children[5].contains(all('accounts-bar')[1])).toBe(true)
    expect(all('accounts-bar').map((b) => b.getAttribute('aria-valuenow'))).toEqual(['23', '59'])
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['23% used', '59% used'])
    // Open: every window on a line of its own, and no phrase.
    draw(props(itemOf(ownerSeed(), 'Lab'), { expanded: true }))
    expect(labels()).toEqual(['5h', 'Weekly', 'Opus'])
    expect(one('accounts-model-hot')).toBeNull()
  })

  it('the per-model window a closed line names, and the windows it shows', () => {
    expect(MODEL_SHOWN_FROM).toBe(90)
    const b = [model('Opus', 95, on(DEC, 5)), model('Sonnet', 91, on(DEC, 5)), model('Haiku', 89, on(DEC, 5))]
    expect(hotModel(b, NOW)!.label).toBe('Opus')
    expect(hotModel([model('Haiku', 89, on(DEC, 5))], NOW)).toBeNull()
    const lab = ownerSeed().profiles.usage[pid('l4b')].buckets
    expect(shownBuckets(lab, NOW, false).map((x) => x.label)).toEqual(['5h', 'Weekly'])
    expect(shownBuckets(lab, NOW, true).map((x) => x.label)).toEqual(['5h', 'Weekly', 'Opus'])
    // A reading with no account-wide window: its one per-model window used
    // most, so the cell is never empty.
    expect(shownBuckets(b, NOW, false).map((x) => x.label)).toEqual(['Opus'])
    expect(shownBuckets([model('Haiku', 40, on(DEC, 5)), model('Sonnet', 60, on(DEC, 5))], NOW, false).map((x) => x.label)).toEqual(['Sonnet'])
    expect(shownBuckets(b, NOW, true).map((x) => x.label)).toEqual(['Opus', 'Sonnet', 'Haiku'])
  })

  it('under 90% nothing is named, and a line with no account-wide window names nothing over itself', () => {
    const s = ownerSeed()
    const lab = s.profiles.usage[pid('l4b')]
    const cool: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, buckets: lab.buckets.map((b) => (b.label === 'Opus' ? { ...b, percent: 89 } : b)) } } } }
    draw(props(itemOf(cool, 'Lab')))
    expect(labels()).toEqual(['5h', 'Weekly'])
    expect(one('accounts-model-hot')).toBeNull()
    expect(one('accounts-meters')!.children).toHaveLength(8)
    // Two at 90% or more: the one used most, once.
    const two: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, buckets: [...lab.buckets, model('Sonnet', 95, on(DEC, 5))] } } } }
    draw(props(itemOf(two, 'Lab')))
    expect(all('accounts-model-hot')).toHaveLength(1)
    expect(one('accounts-model-hot')!.textContent).toBe('Sonnet 95% used')
    expect(one('accounts-meters')!.children).toHaveLength(8)
    // Only a per-model window: it is the line (its own reset), named over nothing.
    const only: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, buckets: [model('Opus', 95, on(DEC, 5))] } } } }
    draw(props(itemOf(only, 'Lab')))
    expect(labels()).toEqual(['Opus'])
    expect(one('accounts-model-hot')).toBeNull()
    expect(all('accounts-reset')).toHaveLength(1)
  })

  it('a long per-model name is cut, its figure never: Codex\'s "GPT-5.3-Codex-Spark Weekly"', () => {
    const s = ownerSeed()
    const lab = s.profiles.usage[pid('l4b')]
    const long: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, buckets: lab.buckets.map((b) => (b.label === 'Opus' ? { ...b, label: 'GPT-5.3-Codex-Spark Weekly' } : b)) } } } }
    draw(props(itemOf(long, 'Lab')))
    const hot = one('accounts-model-hot')!
    expect(hot.textContent).toBe('GPT-5.3-Codex-Spark Weekly 92% used')
    expect(hot.className).toContain('min-w-0')
    expect(one('accounts-model-hot-name')!.className).toContain('truncate')
    expect(one('accounts-model-hot-name')!.textContent).toBe('GPT-5.3-Codex-Spark Weekly')
    // The tooltip says it whole when it is cut.
    expect(one('accounts-model-hot-name')!.dataset.cut).toBe('GPT-5.3-Codex-Spark Weekly 92% used')
    expect(one('accounts-model-hot-figure')!.className).toContain('shrink-0')
    expect(one('accounts-model-hot-figure')!.className).not.toContain('truncate')
    expect(one('accounts-model-hot-figure')!.textContent).toBe(' 92% used')
    // Its line's reset is whole in its own track.
    expect(all('accounts-reset')).toHaveLength(2)
    expect(all('accounts-reset')[1].textContent).toBe('in 1d 19h')
  })

  it('the weekly window used up: its "back" stays in the Resets track, and the model is still named over its bar', () => {
    const s = ownerSeed()
    const lab = s.profiles.usage[pid('l4b')]
    const out: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, buckets: lab.buckets.map((b) => (b.key === 'weekly_all:' ? { ...b, percent: 100 } : b)) } } } }
    draw(props(itemOf(out, 'Lab')))
    const resets = all('accounts-reset')
    expect(resets).toHaveLength(2)
    expect(resets[1].textContent).toBe('back in 1d 19h')
    expect(resets[1].style.color).toBe('var(--status-danger)')
    expect(one('accounts-model-hot')!.textContent).toBe('Opus 92% used')
    expect(one('accounts-meters')!.children[5].contains(one('accounts-model-hot'))).toBe(true)
  })

  it('open: every window', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(labels()).toEqual(['5h', 'Weekly', 'Opus', 'Sonnet'])
  })

  it('each window: its label, a bar filled to the share used, "N% used", and when it resets', () => {
    draw(props(itemOf(ownerSeed(), 'Studio')))
    const bars = all('accounts-bar')
    expect(bars.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['16', '29'])
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['16% used', '29% used'])
    const s = ownerSeed().profiles.usage[pid('stud10')]
    // Planning #518 (the owner, 4 Dec 2026): the time from now, and not the
    // word (the heading says it): 5:25 pm, and 8 Dec 11:00 am, from 2:18 pm on 3 Dec
    // (4d 20h 42m: from a day the hour shown rounds up, so "4d 21h").
    expect(all('accounts-reset').map((e) => e.textContent)).toEqual(['in 3h 7m', 'in 4d 21h'])
    expect(one('accounts-meters')!.className).toContain(METER_COLS)
    // The time from now needs 99 px (accounts-widths.test.ts); the 65 px the
    // day-and-time track gave up went to the bar's floor (96 to 161).
    expect(METER_COLS).toBe(`grid-cols-[44px_minmax(161px,1fr)_68px_minmax(0,${RESETS_PX}px)]`)
    expect(RESETS_PX).toBe(99)
    // The words already on screen pop no tooltip (titleWhenCut); the reset's
    // tooltip says what its words do not: the exact day and time.
    for (const e of all('accounts-window-label')) expect(e.getAttribute('title')).toBeNull()
    expect(all('accounts-reset').map((e) => e.getAttribute('title'))).toEqual(s.buckets.slice(0, 2).map((b) => `Resets ${resetDayTime(b.resetsAt!, NOW)}`))
  })

  it('the window the sort measures room by is the medium one; the others are regular', () => {
    draw(props(itemOf(ownerSeed(), 'Studio'), { sort: '5h' }))
    expect(all('accounts-window-label').map((e) => e.className.includes('font-medium'))).toEqual([true, false])
    draw(props(itemOf(ownerSeed(), 'Studio'), { sort: 'weekly' }))
    expect(all('accounts-window-label').map((e) => e.className.includes('font-medium'))).toEqual([false, true])
    expect(container.innerHTML).not.toMatch(/font-(bold|semibold)/)
  })

  // Planning #518: under Resets soonest the reset that set the line's place
  // is the medium one, as the room sorts' window label is.
  it('under Resets soonest the reset that set the line\'s place is the medium one, in the primary colour; the medium label keeps Room\'s window', () => {
    const bold = () => all('accounts-reset').map((e) => e.className.includes('font-medium'))
    draw(props(itemOf(ownerSeed(), 'Studio'), { sort: 'reset' }))
    expect(all('accounts-reset').map((e) => e.textContent)).toEqual(['in 3h 7m', 'in 4d 21h'])
    expect(bold()).toEqual([true, false])
    expect(all('accounts-reset').map((e) => e.style.color)).toEqual(['var(--text-primary)', 'var(--text-secondary)'])
    expect(all('accounts-window-label').map((e) => e.className.includes('font-medium'))).toEqual([true, false])
    // Family's 5h window reset an hour ago: the week's is the reset still to come.
    draw(props(itemOf(ownerSeed(), 'Family'), { sort: 'reset' }))
    expect(bold()).toEqual([false, true])
    // Research reports only a week.
    draw(props(itemOf(ownerSeed(), 'Research'), { sort: 'reset' }))
    expect(bold()).toEqual([true])
    // Client A's 5h window is used up: when it is back set its place, and it stays red.
    draw(props(itemOf(ownerSeed(), 'Client A'), { sort: 'reset' }))
    expect(bold()).toEqual([true, false])
    expect(all('accounts-reset')[0].style.color).toBe('var(--status-danger)')
    // Under every other sort, no reset is the medium one.
    for (const sort of ['5h', 'weekly', 'name'] as const) {
      draw(props(itemOf(ownerSeed(), 'Studio'), { sort }))
      expect(bold(), sort).toEqual([false, false])
    }
    expect(container.innerHTML).not.toMatch(/font-(bold|semibold)/)
  })

  it('a window past its reset reads 0% used and how long ago it reset; a used-up window says when it is back, in red', () => {
    draw(props(itemOf(ownerSeed(), 'Family')))
    // Family's bars are an estimate from an older reading: "~" (#517).
    expect(all('accounts-used')[0].textContent).toBe('~0% used')
    // Its 5h window reset at 1:05 pm, 73 minutes before 2:18 pm.
    expect(all('accounts-reset')[0].textContent).toBe('reset 1h ago')
    expect(all('accounts-reset')[0].getAttribute('title')).toBe(`Reset ${resetDayTime(new Date(on(DEC, 3, 13, 5)).toISOString(), NOW)}`)
    // Planning #518: the Resets column is the line's normal text colour, not quiet.
    expect(all('accounts-reset')[0].style.color).toBe('var(--text-secondary)')
    draw(props(itemOf(ownerSeed(), 'Client A')))
    // Its 5h window is used up until 6:40 pm.
    expect(all('accounts-reset')[0].textContent).toBe('back in 4h 22m')
    expect(all('accounts-reset')[0].getAttribute('title')).toBe(`Back ${resetDayTime(new Date(on(DEC, 3, 18, 40)).toISOString(), NOW)}`)
    expect(all('accounts-reset')[0].style.color).toBe('var(--status-danger)')
    expect(all('accounts-reset')[1].style.color).toBe('var(--text-secondary)')
  })
})

// Planning #518 (the owner, on beta.27: "one of the most important
// information points doesnt even have its own column - the reset date, and
// time"): the reset is a column of its own, under "Resets" (its heading is
// accounts-page.test.tsx's), on every usage line. The owner, 4 Dec 2026:
// "WHy dont you simply have resets represented in a number of hours from
// now", so it counts down, with the exact day and time as its tooltip.
describe('the Resets column', () => {
  // The time as the locale words it (12- or 24-hour), as the column does.
  const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase()
  const date = (ms: number) => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' })
  const iso = (ms: number) => new Date(ms).toISOString()

  it('the tooltip\'s day and time: Today, Tomorrow, else the date; the locale\'s own clock', () => {
    const today = on(DEC, 3, 20, 50)
    const tomorrow = on(DEC, 4, 8, 50)
    const later = on(DEC, 10, 8, 0)
    expect(resetDayTime(iso(today), NOW)).toBe(`Today ${time(today)}`)
    expect(resetDayTime(iso(tomorrow), NOW)).toBe(`Tomorrow ${time(tomorrow)}`)
    expect(resetDayTime(iso(later), NOW)).toBe(`${date(later)} ${time(later)}`)
    // Just past midnight is tomorrow, whatever the hours between.
    expect(resetDayTime(iso(on(DEC, 4, 0, 5)), NOW)).toMatch(/^Tomorrow /)
    // An earlier day (a reset that has passed) is its date.
    expect(resetDayTime(iso(on(DEC, 2, 9, 0)), NOW)).toBe(`${date(on(DEC, 2, 9, 0))} ${time(on(DEC, 2, 9, 0))}`)
    expect(resetDayTime('not a time', NOW)).toBe('')
  })

  // The time from NOW (2:18 pm on 3 Dec) to a reset `ms` away (negative: past).
  const at = (ms: number) => ({ resetsAt: iso(NOW + ms) })
  const S = 1000

  it('the time from now: "in 42m", "in 2h 14m", "in 3d 4h"; the word "resets" goes (the heading says it)', () => {
    expect(resetText(at(42 * MIN), NOW, false)).toBe('in 42m')
    expect(resetText(at(2 * HOUR + 14 * MIN), NOW, false)).toBe('in 2h 14m')
    expect(resetText(at(3 * DAY + 4 * HOUR), NOW, false)).toBe('in 3d 4h')
    // A whole hour or day drops its zero: "in 2h", "in 3d".
    expect(resetText(at(2 * HOUR), NOW, false)).toBe('in 2h')
    expect(resetText(at(3 * DAY), NOW, false)).toBe('in 3d')
    // Up to a day it counts hours and minutes; from a day, days and hours.
    expect(resetText(at(DAY - MIN), NOW, false)).toBe('in 23h 59m')
    expect(resetText(at(DAY), NOW, false)).toBe('in 1d')
    expect(resetText(at(6 * DAY + 23 * HOUR), NOW, false)).toBe('in 6d 23h')
  })

  it('the time still to wait is rounded UP at the unit shown, so it never says a reset is sooner than it is; under a minute "in 1m", never "in 0m"', () => {
    // Under a day the unit shown is the minute.
    expect(resetText(at(2 * HOUR + 14 * MIN + 1 * S), NOW, false)).toBe('in 2h 15m')
    expect(resetText(at(2 * HOUR + 14 * MIN + 59 * S), NOW, false)).toBe('in 2h 15m')
    expect(resetText(at(MIN + 59 * S), NOW, false)).toBe('in 2m')
    expect(resetText(at(59 * S), NOW, false)).toBe('in 1m')
    expect(resetText(at(1), NOW, false)).toBe('in 1m')
    // From a day the unit shown is the hour.
    expect(resetText(at(3 * DAY + 4 * HOUR + 1 * MIN), NOW, false)).toBe('in 3d 5h')
    expect(resetText(at(3 * DAY + 4 * HOUR + 59 * MIN), NOW, false)).toBe('in 3d 5h')
    // A whole unit stays what it is.
    expect(resetText(at(2 * HOUR + 14 * MIN), NOW, false)).toBe('in 2h 14m')
    expect(resetText(at(3 * DAY + 4 * HOUR), NOW, false)).toBe('in 3d 4h')
    // The round-up carries into the next unit.
    expect(resetText(at(59 * MIN + 30 * S), NOW, false)).toBe('in 1h')
    expect(resetText(at(DAY - 30 * S), NOW, false)).toBe('in 1d')
    expect(resetText(at(DAY + 1 * MIN), NOW, false)).toBe('in 1d 1h')
    expect(resetText(at(6 * DAY + 23 * HOUR + 30 * MIN), NOW, false)).toBe('in 7d')
    // A used-up window's "back in" rounds the same way: it is never said to be back sooner than it is.
    expect(resetText(at(3 * DAY + 4 * HOUR + 1 * MIN), NOW, true)).toBe('back in 3d 5h')
    expect(resetText(at(2 * HOUR + 14 * MIN + 1 * S), NOW, true)).toBe('back in 2h 15m')
  })

  it('sampled every 12,345 ms from 1 ms to 8 days: never shown sooner than it is, never a unit later, no unit of 0', () => {
    // 12,345 ms and a minute share only a factor of 15 ms, and the loop starts
    // at 1 ms, so no sample lands exactly on a minute: the exact-unit cases
    // are the test above's, this one is the waits between them.
    const shownMs = (text: string): number => {
      const m = /^in (?:(\d+)d)? ?(?:(\d+)h)? ?(?:(\d+)m)?$/.exec(text)
      if (!m) throw new Error('unreadable: ' + text)
      return ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * MIN
    }
    for (let ms = 1; ms < 8 * DAY; ms += 12_345) {
      const text = resetText(at(ms), NOW, false)
      expect(text, `${ms} ms`).not.toMatch(/\b0[dhm]\b/)
      const shown = shownMs(text)
      expect(shown, `${ms} ms said "${text}"`).toBeGreaterThanOrEqual(ms)
      // The unit shown: the minute under a day, else the hour.
      expect(shown - ms, `${ms} ms said "${text}"`).toBeLessThan(shown >= DAY ? HOUR : MIN)
    }
  })

  it('a used-up window: when it is back, "back in 2h 14m"', () => {
    expect(resetText(at(2 * HOUR + 14 * MIN), NOW, true)).toBe('back in 2h 14m')
    expect(resetText(at(3 * DAY + 4 * HOUR), NOW, true)).toBe('back in 3d 4h')
    expect(resetText(at(30 * S), NOW, true)).toBe('back in 1m')
  })

  it('a window projected past its reset: how long ago, in one unit rounded down; at its reset time exactly, it has reset', () => {
    expect(resetText(at(-12 * MIN), NOW, false)).toBe('reset 12m ago')
    expect(resetText(at(-(3 * HOUR + 59 * MIN)), NOW, false)).toBe('reset 3h ago')
    expect(resetText(at(-(2 * DAY + 23 * HOUR)), NOW, false)).toBe('reset 2d ago')
    expect(resetText(at(-59 * S), NOW, false)).toBe('reset just now')
    expect(resetText(at(0), NOW, false)).toBe('reset just now')
    // A used-up window whose reset has passed is not used up: it has reset.
    expect(resetText(at(-12 * MIN), NOW, true)).toBe('reset 12m ago')
  })

  it('a time that cannot be read, or none, says nothing', () => {
    expect(resetText({ resetsAt: 'not a time' }, NOW, false)).toBe('')
    expect(resetText({ resetsAt: '' }, NOW, true)).toBe('')
    expect(resetText({ resetsAt: undefined as unknown as string }, NOW, false)).toBe('')
    expect(resetTitle({ resetsAt: 'not a time' }, NOW, false)).toBe('')
  })

  it('its tooltip holds the exact day and time: "Resets Tomorrow 8:50 am", "Back ...", "Reset Today 1:05 pm"', () => {
    const tomorrow = on(DEC, 4, 8, 50)
    expect(resetTitle({ resetsAt: iso(tomorrow) }, NOW, false)).toBe(`Resets Tomorrow ${time(tomorrow)}`)
    expect(resetTitle({ resetsAt: iso(tomorrow) }, NOW, true)).toBe(`Back Tomorrow ${time(tomorrow)}`)
    const passed = on(DEC, 3, 13, 5)
    expect(resetTitle({ resetsAt: iso(passed) }, NOW, false)).toBe(`Reset Today ${time(passed)}`)
    const later = on(DEC, 10, 8, 0)
    expect(resetTitle({ resetsAt: iso(later) }, NOW, false)).toBe(`Resets ${date(later)} ${time(later)}`)
    // At its reset time exactly, it has reset.
    expect(resetTitle({ resetsAt: iso(NOW) }, NOW, false)).toBe(`Reset Today ${time(NOW)}`)
  })

  it('on every usage line, in its own track, lined up with the heading: 5h and weekly each on their own line, in the line\'s 12 px and normal colour', () => {
    for (const name of ['Work', 'Studio', 'Family', 'Client A']) {
      draw(props(itemOf(ownerSeed(), name)))
      const meters = one('accounts-meters')!
      const lines = all('accounts-window-label').length
      expect(lines).toBe(2)
      // Four tracks a line (label, bar, figure, reset): the reset is each line's fourth cell.
      expect(meters.children).toHaveLength(4 * lines)
      const resets = all('accounts-reset')
      expect(resets).toHaveLength(lines)
      resets.forEach((r, i) => expect(meters.children[4 * i + 3]).toBe(r))
      for (const r of resets) {
        expect(r.textContent).not.toMatch(/\bresets\b/)
        // The time from now, back in it, or since it reset; the day and time in its tooltip.
        expect(r.textContent).toMatch(/^((back )?in \d+[dhm]( \d+[hm])?|reset (just now|\d+[dhm] ago))$/)
        expect(r.getAttribute('title')).toMatch(/^(Resets|Back|Reset) \S/)
        expect(r.textContent).not.toMatch(/\bat\b/)
        expect(r.className).toContain('text-[12px]')
        expect(r.className).not.toContain('text-[11px]')
        expect(r.style.color).not.toBe('var(--text-muted)')
      }
    }
  })
})

describe('the quiet notes: none on the closed line, every one on the open part\'s Usage read row (#517)', () => {
  const inLine = (id: string) => one('accounts-usage')!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const inMore = (id: string) => one('more')!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

  it('an idle account read some time ago: its figures marked "~"; its age and that the bars are an estimate, on the open line', () => {
    draw(props(itemOf(ownerSeed(), 'Family')))
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['~0% used', '~18% used'])
    expect(all('accounts-bar').map((e) => e.getAttribute('aria-valuetext'))).toEqual(['about 0% used', 'about 18% used'])
    expect(inLine('accounts-note')).toBeNull()
    expect(inMore('accounts-note')!.textContent).toBe('Last reading 3 h ago · estimate')
    expect(one('accounts-usage')!.children).toHaveLength(1)
    // No source line before it: the note is the row's value, in the row's own
    // 12 px and colour, not a quiet 11 px line (#517 UX review).
    expect(inMore('accounts-source')).toBeNull()
    expect(inMore('accounts-note')!.className).toBe('block truncate')
    expect(inMore('accounts-note')!.style.color).toBe('')
  })

  it('a rate limit counts down quietly on the open line only (it never stops a session starting)', () => {
    draw(props(itemOf(ownerSeed(), 'Hobby')))
    expect(inLine('accounts-rate-limited')).toBeNull()
    const l = inMore('accounts-rate-limited')!
    expect(l.textContent).toBe('Rate limited · next check in 9:32')
    // After its source line ("Updated 11 min ago"): quiet.
    expect(inMore('accounts-source')!.textContent).toBe('Updated 11 min ago')
    expect(l.style.color).toBe('var(--text-muted)')
    expect(l.className).toContain('text-[11px]')
    // The words are a status; the ticking time is not announced.
    expect(l.getAttribute('role')).toBe('status')
    expect(l.querySelector('[data-testid="accounts-rate-limited-countdown"]')!.getAttribute('aria-live')).toBe('off')
    // A fresh reading: no "~".
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['42% used', '27% used'])
  })

  it('a per-model window named on an estimate\'s line reads "~" too', () => {
    const s = ownerSeed()
    const lab = s.profiles.usage[pid('l4b')]
    const old: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, estimate: true, fetchedAt: NOW - 2 * HOUR } } } }
    draw(props(itemOf(old, 'Lab')))
    expect(one('accounts-model-hot')!.textContent).toBe('Opus ~92% used')
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['~23% used', '~59% used'])
    const limited: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('l4b')]: { ...lab, rateLimitedUntil: NOW + 5 * MIN } } } }
    draw(props(itemOf(limited, 'Lab')))
    expect(one('accounts-model-hot')!.textContent).toBe('Opus 92% used')
    expect(inLine('accounts-rate-limited')).toBeNull()
    expect(inMore('accounts-rate-limited')).not.toBeNull()
  })

  it('in use and waiting for its session\'s first report: its figures marked "~"; the open line says so, with the last reading\'s age', () => {
    draw(props(itemOf(troubleSeed(), 'Work')))
    expect(all('accounts-used').length).toBeGreaterThan(0)
    for (const e of all('accounts-used')) expect(e.textContent).toMatch(/^~\d+% used$/)
    expect(inLine('accounts-note')).toBeNull()
    expect(inMore('accounts-note')!.textContent).toBe('Waiting for its session’s first reading · last reading 14 min ago')
    expect(inMore('accounts-source')).toBeNull()
    expect(inMore('accounts-note')!.className).toBe('block truncate')
    // With no source line the sentence is the row's value, a plain truncating
    // span: it takes its whole words as a title while it is cut (as the same
    // sentence drawn as a quiet line does), and none while it fits.
    const note = inMore('accounts-note')!
    expect(note.getAttribute('title')).toBeNull()
    hoverCut(note, 300, 120)
    expect(note.getAttribute('title')).toBe('Waiting for its session’s first reading · last reading 14 min ago')
    hoverCut(note, 120, 120)
    expect(note.getAttribute('title')).toBeNull()
  })

  it('a rate limit with no source line before it is the row\'s value, in the row\'s own style', () => {
    const s = ownerSeed()
    const hobby = s.profiles.usage[pid('h0bby')]
    const failed: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('h0bby')]: { ...hobby, status: 'error', detail: 'timeout', buckets: [] } } } }
    draw(props(itemOf(failed, 'Hobby'), { expanded: true }))
    expect(inMore('accounts-source')).toBeNull()
    const l = inMore('accounts-rate-limited')!
    expect(l.textContent).toBe('Rate limited · next check in 9:32')
    expect(l.className).toContain('text-[12px]')
    expect(l.className).not.toContain('text-[11px]')
    expect(l.style.color).toBe('')
  })

  // The readings hold block paragraphs (a quiet note, the rate limit), and a
  // paragraph is not phrasing content: its container is a div, never a span.
  it('the Usage read row\'s readings sit in a div, so no paragraph is inside a span', () => {
    const s = ownerSeed()
    const hobby = s.profiles.usage[pid('h0bby')]
    const failed: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('h0bby')]: { ...hobby, status: 'error', detail: 'timeout', buckets: [] } } } }
    for (const seed of [s, failed]) {
      draw(props(itemOf(seed, 'Hobby'), { expanded: true }))
      const row = one('accounts-readings-row')!
      const para = inMore('accounts-rate-limited')!
      expect(para.tagName).toBe('P')
      expect(row.contains(para)).toBe(true)
      // The paragraph's nearest ancestor inside the row's value box is the
      // readings container, and it is a div.
      expect(para.parentElement!.tagName).toBe('DIV')
      for (const p of one('more')!.querySelectorAll('p')) expect(p.closest('span'), p.textContent ?? '').toBeNull()
    }
  })

  it('the open line is "Usage read", after Credits', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    const labelsOf = [...one('more')!.querySelectorAll('[data-testid="accounts-form-label"]')].map((e) => e.textContent)
    expect(labelsOf.slice(0, 2)).toEqual(['Credits', 'Usage read'])
    expect(labelsOf).not.toContain('Readings')
  })

  it('open: the line shows no note; the Readings row says where the figure is from and the age of a window kept from an older reading', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(one('accounts-usage')!.querySelector('[data-testid="accounts-note"]')).toBeNull()
    expect(one('accounts-source')!.textContent).toBe('Live from its open session')
    expect(one('accounts-window-age')!.textContent).toBe('Sonnet as of 3 h ago')
    // The ages are cut at the end of a narrow value box: their whole words
    // as a title while cut, none while they fit.
    const age = one('accounts-window-age')!
    expect(age.getAttribute('title')).toBeNull()
    hoverCut(age, 260, 90)
    expect(age.getAttribute('title')).toBe('Sonnet as of 3 h ago')
    hoverCut(age, 90, 90)
    expect(age.getAttribute('title')).toBeNull()
    expect(keptWindowAges(ownerSeed().profiles.usage[pid('w0rk')].buckets, NOW)).toEqual(['Sonnet as of 3 h ago'])
  })

  it('the credits row: a profile\'s money with its own age; a registry account\'s count', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    expect(one('accounts-credits-row')!.textContent).toBe(`Credits${money(37.6, 'USD')} left · as of 12 min ago`)
    draw(props(itemOf(ownerSeed(), 'Build'), { expanded: true }))
    expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
    expect(one('accounts-source')!.textContent).toBe('Updated just now, from its open session')
    expect(creditsCount('1,250 credits')).toBe('1,250')
    expect(creditsCount('Unlimited')).toBe('Unlimited')
  })
})

// #517: a tooltip that repeats the words on screen pops a box that says
// nothing new (the open line's "Readings" label did, and read as a button).
describe('titleWhenCut: a tooltip only while the text is cut', () => {
  const box = (scroll: [number, number], client: [number, number]) => {
    const el = document.createElement('span')
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scroll[0] })
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scroll[1] })
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: client[0] })
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: client[1] })
    return el
  }
  const hover = (el: HTMLElement, text: string) => titleWhenCut(text)({ currentTarget: el } as unknown as React.MouseEvent<HTMLElement>)

  it('cut across or down: the full text; whole: no title, and one set before is taken away', () => {
    const wide = box([240, 20], [120, 20])
    hover(wide, 'w***@example.com · Primary · Reviewer')
    expect(wide.title).toBe('w***@example.com · Primary · Reviewer')
    const tall = box([120, 40], [120, 20])
    hover(tall, 'Two lines of words')
    expect(tall.title).toBe('Two lines of words')
    const whole = box([80, 20], [120, 20])
    whole.title = 'stale'
    hover(whole, 'Usage read')
    expect(whole.hasAttribute('title')).toBe(false)
  })

  it('a form label on the page: no title at rest; hovered while cut, its words', () => {
    draw(props(itemOf(ownerSeed(), 'Work'), { expanded: true }))
    const label = [...one('more')!.querySelectorAll<HTMLElement>('[data-testid="accounts-form-label"]')].find((e) => e.textContent === 'Usage read')!
    expect(label.getAttribute('title')).toBeNull()
    Object.defineProperty(label, 'scrollWidth', { configurable: true, value: 200 })
    Object.defineProperty(label, 'clientWidth', { configurable: true, value: 90 })
    act(() => { label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
    expect(label.getAttribute('title')).toBe('Usage read')
  })
})

describe('in place of meters', () => {
  it('a parked account: the short line and Make active, never a meter', () => {
    const onMakeActive = vi.fn()
    draw(props(itemOf(ownerSeed(), 'Teaching'), { onMakeActive }))
    expect(one('accounts-parked')!.textContent).toBe(PARKED_SHORT_LINE)
    expect(one('accounts-meters')).toBeNull()
    act(() => one('accounts-make-active')!.click())
    expect(onMakeActive).toHaveBeenCalledTimes(1)
  })

  it('an account that must sign in again: the one button, with its problem, and how old its last reading is', () => {
    const onSignInAgain = vi.fn()
    draw(props(itemOf(ownerSeed(), 'Client C'), { onSignInAgain }))
    const a = one('accounts-signin-action')!
    expect(a.textContent).toBe('Sign in againLast reading 5 days ago')
    act(() => a.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('cl1entc'), source: 'profile' }, null)
  })

  it('a duplicate signs in as its own account, and the open part says what its reason does not', () => {
    const onSignInAgain = vi.fn()
    draw(props(itemOf(troubleSeed(), 'Studio'), { onSignInAgain, expanded: true }))
    act(() => one('accounts-signin-action')!.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('stud10'), source: 'profile' }, { kind: 'duplicate', account: 'w***@example.com', profileIds: [pid('w0rk')] })
    expect(one('accounts-signin-note')!.textContent).toContain('w***@example.com')
  })

  it('no reading yet, and a read that failed with its reason', () => {
    draw(props(itemOf(troubleSeed(), 'Lab')))
    expect(one('accounts-no-reading')!.textContent).toBe(NO_READING_LINE)
    draw(props(itemOf(troubleSeed(), 'Client D')))
    expect(one('accounts-unavailable')!.textContent).toBe('Couldn’t load usage (HTTP 503).')
  })

  it('a registry account billed per token, one with no session yet, and one signed out', () => {
    draw(props(itemOf(troubleSeed(), 'Metered')))
    expect(container.textContent).toContain(PER_TOKEN_LINE)
    draw(props(itemOf(troubleSeed(), 'Fresh')))
    expect(container.textContent).toContain(NO_SESSION_YET_LINE)
    const onSignInAgain = vi.fn()
    draw(props(itemOf(troubleSeed(), 'Build'), { onSignInAgain }))
    expect(one('accounts-signin-action')!.textContent).toBe('Sign in againLast reading 2 days ago')
    act(() => one('accounts-signin-action')!.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'codex', id: rid(1), source: 'registry' })
  })

  it('the first drawing, before a line\'s reading: the meters\' placeholder, never "couldn\'t load"', () => {
    const s = ownerSeed()
    const item = itemOf({ ...s, reading: true, profiles: { ...s.profiles, usage: {} } }, 'Studio')
    draw(props(item, { reading: true }))
    expect(one('accounts-meters-pending')).not.toBeNull()
    expect(one('accounts-unavailable')).toBeNull()
  })

  it('an account the background check read a while ago keeps "Updated <age>" as its source', () => {
    draw(props(itemOf(ownerSeed(), 'Research'), { expanded: true }))
    expect(one('accounts-source')!.textContent).toBe('Updated 6 min ago')
    expect(HOUR).toBeGreaterThan(0)
  })
})

// Ported from account-usage-panel.test.tsx ("the credits row", P3.14): the
// Credits row moved from under a card's bars to the open part's Credits row;
// its words are the same helpers'.
describe('the Credits row (P3.14, carried over)', () => {
  describe('Codex: codexCreditsText', () => {
    it('a balance reads in Codex credits, the count the CLI itself prints, at most two fraction digits', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })).toBe(`${count(1250)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.5 })).toBe(`${count(0.5)} credits`)
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1.23456 })!
      expect(text).toBe(`${count(1.23)} credits`)
      expect(text).not.toContain('456')
    })

    it('a positive balance under the smallest figure shown reads "<0.01 credits", never "0 credits"', () => {
      const small = `<${count(0.01)} credits`
      for (const balance of [0.004, 0.001, 0.0049, 1e-12]) {
        expect(codexCreditsText({ hasCredits: true, unlimited: false, balance }), String(balance)).toBe(small)
      }
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0.005 })).toBe(`${count(0.01)} credits`)
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: 0 })).toBe(`${count(0)} credits`)
    })

    it('unlimited reads "Unlimited"; nothing to say is no text; never money', () => {
      expect(codexCreditsText({ hasCredits: true, unlimited: true, balance: null })).toBe('Unlimited')
      expect(codexCreditsText({ hasCredits: false, unlimited: true, balance: 5 })).toBe('Unlimited')
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: null })).toBeNull()
      expect(codexCreditsText({ hasCredits: false, unlimited: false, balance: 12 })).toBeNull()
      expect(codexCreditsText({ hasCredits: true, unlimited: false, balance: null })).toBeNull()
      const text = codexCreditsText({ hasCredits: true, unlimited: false, balance: 1250 })!
      expect(text).not.toMatch(/USD|GBP|EUR/)
      for (const symbol of ['$', String.fromCharCode(0xa3), String.fromCharCode(0x20ac)]) expect(text).not.toContain(symbol)
    })
  })

  describe('Claude Code: creditsText', () => {
    it('"<money> left", "<money> used", "Out of credits · <money> used" and "Off"', () => {
      expect(creditsText({ currency: 'GBP', remaining: 12.5, used: 7.5, limit: 20, enabled: true })).toBe(`${money(12.5, 'GBP')} left`)
      expect(creditsText({ currency: 'GBP', remaining: null, used: 4, limit: null, enabled: true })).toBe(`${money(4, 'GBP')} used`)
      expect(creditsText({ currency: 'GBP', remaining: 0, used: 20, limit: 20, enabled: false, disabledReason: 'out_of_credits' })).toBe(`Out of credits ${String.fromCharCode(0xb7)} ${money(20, 'GBP')} used`)
      expect(creditsText({ currency: 'GBP', remaining: null, used: 0, limit: null, enabled: false })).toBe('Off')
    })
  })

  describe('a Codex account\'s row', () => {
    const build = (change: (s: Seed) => void) => { const s = ownerSeed(); change(s); return itemOf(s, 'Build') }
    const view = (s: Seed) => s.registry.usage[rid(1)]!

    it('a balance is the count alone beside its "Credits" label; unlimited reads "Unlimited"', () => {
      draw(props(build(() => {}), { expanded: true }))
      expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
      draw(props(build((s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: true, unlimited: true, balance: null } } }), { expanded: true }))
      expect(one('accounts-credits')!.textContent).toBe('CreditsUnlimited')
    })

    it('no row with nothing to say, no bars to sit beside, a signed-out account or a parked one', () => {
      const cases: Array<[string, (s: Seed) => void]> = [
        ['no credits', (s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: false, unlimited: false, balance: 40 } } }],
        ['no bars', (s) => { s.registry.usage[rid(1)] = { ...view(s), buckets: [] } }],
        ['signed out', (s) => { s.registry.usage[rid(1)] = { ...view(s), status: 'not-signed-in', source: 'last-seen' } }],
        ['parked', (s) => { s.accounts!.accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, lifecycle: 'inactive' as const } : a)); s.registry.usage[rid(1)] = { ...view(s), status: 'inactive' } }],
      ]
      for (const [what, change] of cases) {
        draw(props(build(change), { expanded: true }))
        expect(one('accounts-credits'), what).toBeNull()
      }
    })
  })
})
