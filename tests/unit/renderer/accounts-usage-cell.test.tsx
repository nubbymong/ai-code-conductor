// @vitest-environment jsdom
//
// The Accounts page's Usage cell, carrying the
// Account usage card's behaviour over (#507 what is used, #509 readings, #510
// states, #511 per-model windows), with the neatness pass:
//  - label 44, bar at least 161, "N% used" in 68 (room for an estimate's
//    "~"), then the Resets column, 99 (item 4; #517; the
//    reset is a column of its own, in the line's 12 px: the time from now,
//    "in 2h 14m", with the exact day and time as its tooltip);
//  - closed, every line has one shape: the
//    account-wide windows and nothing under them; a per-model window at 90%
//    or more is named on the last of them, above its bar ("Opus 92% used"),
//    never in the Resets track (every line keeps its reset),
//    an estimate's figures are marked "~"; open, every window, and every
//    note on the Usage read row;
//  - only a used-up window's "back" is coloured; a rate limit is quiet
//    (item 7); sizes 12 and 11, weights 400 and 500 (item 2).
// 2.1.3-beta.31: the cell is the right bar's
// Usage section, and the bars went: every window the reading reports is a
// row of its label, its dot, "N% used" and the hours to its reset, one big
// number rounded up (the exact day and time its tooltip). The line keeps one
// figure: the dot and "N% used" of its worst account-wide window, or a word
// or two in place of one. 2.1.3-beta.32 (the approved "Accounts page"
// mockup v1): the Usage read row is the Usage heading's aside
// ("Live · 2 min ago", "Last reading 4 min ago"), where the figure is from
// and its notes its tooltip; a rate limit is a row of its own; and in place
// of the windows, a word or two, the reason as the tooltip. 2.1.3-beta.33
// lane V2 (the approved mockup v2): each window is a pie in the one band
// rule's colour and "N%", no rail; the 5h window has a row only while it
// blocks; a card is the week's pie, "N%" and the small red "5h" mark.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ledgerItems, type LedgerItem } from '../../../src/renderer/components/accounts/ledger'
import {
  UsageCell, usageMoreRows, usageAside, usageHeadRefresh, shownBuckets, windowOldAge, creditsCount, resetDayTime, resetText, resetTitle, type UsageCellProps,
  hoursToReset, lineFigure, noSessionYet,
} from '../../../src/renderer/components/accounts/UsageCell'
import { INACTIVE_USAGE_LINE } from '../../../src/renderer/components/accounts/words'
import { AccountCard } from '../../../src/renderer/components/accounts/AccountCard'
import { FormRow, MUTED, NO_READING_LINE, NO_SESSION_YET_LINE, PER_TOKEN_LINE, WAITING_FIRST_LINE, codexCreditsText, creditsText } from '../../../src/renderer/components/accounts/usage-parts'
import { titleWhenCut } from '../../../src/renderer/components/rows/RowParts'
import { DAY, HOUR, MIN, NOW, DEC, on, model, ownerSeed, troubleSeed, pid, rid, weekly, type Seed } from './fixtures/accounts-page-seeds'
import { mergeRolloutRateLimits, readingToBuckets } from '../../../src/main/providers/codex/rate-limits'
import type { UsageBucket } from '../../../src/shared/usage-types'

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
  item, now: NOW, reading: false, nameOf: () => 'Work', onSignInAgain: vi.fn(), ...over,
})
function draw(p: UsageCellProps) {
  act(() => root.render(
    <div>
      <UsageCell {...p} />
      <div data-testid="more">{usageMoreRows(p).map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}</div>
    </div>,
  ))
}
const all = (id: string, root: ParentNode = container) => [...root.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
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

  it('open: every window but the 5h one, which has a row only while it blocks (lane V2)', () => {
    draw(props(itemOf(ownerSeed(), 'Work')))
    expect(labels()).toEqual(['Weekly', 'Opus', 'Sonnet'])
    draw(props(itemOf(ownerSeed(), 'Client A')))
    expect(labels()).toEqual(['5h', 'Weekly'])
  })

})

// (The owner, on beta.27: "one of the most important
// information points doesnt even have its own column - the reset date, and
// time"): the reset is a column of its own, under "Resets" (its heading is
// accounts-page.test.tsx's), on every usage line. The owner, 4 Dec 2026:
// "WHy dont you simply have resets represented in a number of hours from
// now", so it counts down, with the exact day and time as its tooltip.
describe('the Resets column', () => {
  // The time on the 24-hour clock, as the Services overlay and the Machines
  // page write it (lane V2 fix round: one time style in the app).
  const two = (n: number) => String(n).padStart(2, '0')
  const time = (ms: number) => `${two(new Date(ms).getHours())}:${two(new Date(ms).getMinutes())}`
  const date = (ms: number) => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' })
  const iso = (ms: number) => new Date(ms).toISOString()

  it('the tooltip\'s day and time: Today, Tomorrow, else the date; the 24-hour clock, never am or pm', () => {
    const today = on(DEC, 3, 20, 50)
    const tomorrow = on(DEC, 4, 8, 50)
    const later = on(DEC, 10, 8, 0)
    expect(resetDayTime(iso(today), NOW)).toBe('Today 20:50')
    expect(resetDayTime(iso(tomorrow), NOW)).toBe('Tomorrow 08:50')
    expect(resetDayTime(iso(later), NOW)).toBe(`${date(later)} 08:00`)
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

  it('its tooltip holds the exact day and time: "Resets Tomorrow 08:50", "Back ...", "Reset Today 13:05"', () => {
    const tomorrow = on(DEC, 4, 8, 50)
    expect(resetTitle({ resetsAt: iso(tomorrow) }, NOW, false)).toBe('Resets Tomorrow 08:50')
    expect(resetTitle({ resetsAt: iso(on(DEC, 3, 13, 5)) }, NOW, false)).toBe('Reset Today 13:05')
    expect(resetTitle({ resetsAt: iso(tomorrow) }, NOW, false)).toBe(`Resets Tomorrow ${time(tomorrow)}`)
    expect(resetTitle({ resetsAt: iso(tomorrow) }, NOW, true)).toBe(`Back Tomorrow ${time(tomorrow)}`)
    const passed = on(DEC, 3, 13, 5)
    expect(resetTitle({ resetsAt: iso(passed) }, NOW, false)).toBe(`Reset Today ${time(passed)}`)
    const later = on(DEC, 10, 8, 0)
    expect(resetTitle({ resetsAt: iso(later) }, NOW, false)).toBe(`Resets ${date(later)} ${time(later)}`)
    // At its reset time exactly, it has reset.
    expect(resetTitle({ resetsAt: iso(NOW) }, NOW, false)).toBe(`Reset Today ${time(NOW)}`)
  })

})

describe('the Usage heading\'s aside and the bar\'s rows (#517; the Usage read row merged into the heading, 2.1.3-beta.32)', () => {
  const inLine = (id: string) => one('accounts-usage')!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const inMore = (id: string) => one('more')!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const labelsOfMore = () => [...one('more')!.querySelectorAll('[data-testid="accounts-form-label"]')].map((e) => e.textContent)

  it('a rate limit counts down on a row of its own in the bar, quietly a status (it never stops a session starting)', () => {
    const p = props(itemOf(ownerSeed(), 'Hobby'))
    draw(p)
    expect(inLine('accounts-rate-limited')).toBeNull()
    expect(labelsOfMore()).toContain('Rate limited')
    const l = inMore('accounts-rate-limited')!
    expect(l.textContent).toBe('Next check in 9:32')
    // The words are a status; the ticking time is not announced.
    expect(l.getAttribute('role')).toBe('status')
    expect(l.querySelector('[data-testid="accounts-rate-limited-countdown"]')!.getAttribute('aria-live')).toBe('off')
    // Where the figure is from is the heading's tooltip.
    expect(usageAside(p)).toEqual({ text: 'Last reading 11 min ago', title: 'Updated 11 min ago', live: false })
    // A fresh reading: no "~".
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['27%'])
  })

  it('in use and waiting for its session\'s first report: its figures marked "~"; the heading says its last reading, its tooltip that it waits', () => {
    const p = props(itemOf(troubleSeed(), 'Work'))
    draw(p)
    expect(all('accounts-used').length).toBeGreaterThan(0)
    for (const e of all('accounts-used')) expect(e.textContent).toMatch(/^~\d+%$/)
    expect(inLine('accounts-note')).toBeNull()
    expect(one('more')!.textContent).not.toContain('Waiting')
    expect(usageAside(p)).toEqual({ text: 'Last reading 14 min ago', title: 'Waiting for its session’s first reading · last reading 14 min ago', live: false })
  })

  it('a rate limit with no reading before it: the same row', () => {
    const s = ownerSeed()
    const hobby = s.profiles.usage[pid('h0bby')]
    const failed: Seed = { ...s, profiles: { ...s.profiles, usage: { ...s.profiles.usage, [pid('h0bby')]: { ...hobby, status: 'error', detail: 'timeout', buckets: [] } } } }
    draw(props(itemOf(failed, 'Hobby')))
    expect(inMore('accounts-rate-limited')!.textContent).toBe('Next check in 9:32')
    expect(inMore('accounts-rate-limited')!.className).toContain('text-[12px]')
  })

  it('no Usage read row: Credits, and nothing that says where the figure is from', () => {
    draw(props(itemOf(ownerSeed(), 'Work')))
    expect(labelsOfMore()).toEqual(['Credits'])
    expect(one('accounts-readings-row')).toBeNull()
    expect(one('accounts-source')).toBeNull()
  })

  it('live from its open session: "Live · N ago"; the tooltip says so, and the age of a window kept from an older reading', () => {
    const p = props(itemOf(ownerSeed(), 'Work'))
    draw(p)
    expect(one('accounts-usage')!.querySelector('[data-testid="accounts-note"]')).toBeNull()
    const aside = usageAside(p)!
    expect(aside.live).toBe(true)
    expect(aside.text).toMatch(/^Live · /)
    // The age of the window kept from an older reading is on its own line now (PARI42 PR 2).
    expect(aside.title).toBe('Live from its open session')
    const kept = ownerSeed().profiles.usage[pid('w0rk')].buckets
    // The heading's time is the newest window's, the live reading's own (a window older than it says its age).
    expect(kept.map((b) => windowOldAge(b, NOW, NOW - 40 * 1000))).toEqual([null, null, null, '3h old'])
    expect(kept.map((b) => windowOldAge(b, NOW, null))).toEqual([null, null, null, '3h old'])
  })

  // PARI42 PR 2: a window kept from an older reading says its own age on its
  // line, in the open (it used to be a tooltip only); Live covers the windows
  // the open session reported, and says nothing of the others.
  it('a window kept from an older reading says its own age on its line; the windows the live session reported say none', () => {
    const p = props(itemOf(ownerSeed(), 'Work'))
    draw(p)
    const lines = all('accounts-window')
    const sonnet = lines.find((l) => l.querySelector('[data-testid="accounts-window-label"]')?.textContent === 'Sonnet')!
    expect(sonnet.querySelector('[data-testid="accounts-window-old"]')?.textContent).toBe('3h old')
    const others = lines.filter((l) => l !== sonnet)
    expect(others.length).toBeGreaterThan(0)
    for (const l of others) expect(l.querySelector('[data-testid="accounts-window-old"]'), l.textContent ?? '').toBeNull()
    // The heading's tooltip no longer carries the age: the line says it.
    expect(usageAside(p)!.title).toBe('Live from its open session')
  })

  it('the credits row: a profile\'s money with its own age; a registry account\'s count', () => {
    draw(props(itemOf(ownerSeed(), 'Work')))
    expect(one('accounts-credits-row')!.textContent).toBe(`Credits${money(37.6, 'USD')} left · as of 12 min ago`)
    const build = props(itemOf(ownerSeed(), 'Build'))
    draw(build)
    expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
    expect(usageAside(build)).toEqual({ text: 'Live · just now', title: 'Updated just now, from its open session', live: true })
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
    draw(props(itemOf(ownerSeed(), 'Work')))
    const label = [...one('more')!.querySelectorAll<HTMLElement>('[data-testid="accounts-form-label"]')].find((e) => e.textContent === 'Credits')!
    expect(label.getAttribute('title')).toBeNull()
    Object.defineProperty(label, 'scrollWidth', { configurable: true, value: 200 })
    Object.defineProperty(label, 'clientWidth', { configurable: true, value: 90 })
    act(() => { label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })) })
    expect(label.getAttribute('title')).toBe('Credits')
  })

  it('the words in place of the windows: a word or two, and the reason always its tooltip', () => {
    draw(props(itemOf(ownerSeed(), 'Teaching')))
    const instead = one('accounts-parked')!
    expect(instead.textContent).toBe('Not read')
    expect(instead.getAttribute('title')).toBe(INACTIVE_USAGE_LINE)
  })
})

describe('in place of meters', () => {
  it('an inactive account: "Not read", never a meter, and no Make active of its own (the Active switch is the control)', () => {
    draw(props(itemOf(ownerSeed(), 'Teaching')))
    expect(one('accounts-parked')!.textContent).toBe('Not read')
    expect(one('accounts-parked')!.title).toBe(INACTIVE_USAGE_LINE)
    expect(one('accounts-meters')).toBeNull()
    expect(one('accounts-make-active')).toBeNull()
  })

  it('an account that must sign in again: the one button, with its problem; how old its last reading is, the heading\'s', () => {
    const onSignInAgain = vi.fn()
    const p = props(itemOf(ownerSeed(), 'Client C'), { onSignInAgain })
    draw(p)
    const a = one('accounts-signin-action')!
    expect(a.textContent).toBe('Sign in again')
    expect(usageAside(p)?.text).toBe('Last reading 5 days ago')
    act(() => a.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('cl1entc'), source: 'profile' }, null)
  })

  it('a duplicate signs in as its own account, and the open part says what its reason does not', () => {
    const onSignInAgain = vi.fn()
    draw(props(itemOf(troubleSeed(), 'Studio'), { onSignInAgain }))
    // Review F3 (second round): its button in the one to three words every
    // other sign-in's says; what it does for a duplicate is its hover.
    const button = one('accounts-signin-action')!.querySelector('button')!
    expect(button.textContent).toBe('Sign in again')
    expect(button.title).toBe('Sign in as its own account')
    act(() => button.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'claude', id: pid('stud10'), source: 'profile' }, { kind: 'duplicate', account: 'w***@example.com', profileIds: [pid('w0rk')] })
    // In a word or two on its Sign-in row; what the reason does not say, the tooltip.
    expect(one('accounts-signin-note')!.textContent).toBe('Same account')
    expect(one('accounts-signin-note')!.title).toContain('w***@example.com')
  })

  it('no reading yet, and a read that failed with its reason', () => {
    draw(props(itemOf(troubleSeed(), 'Lab')))
    expect(one('accounts-no-reading')!.textContent).toBe('No reading')
    expect(one('accounts-no-reading')!.title).toBe(NO_READING_LINE)
    draw(props(itemOf(troubleSeed(), 'Client D')))
    expect(one('accounts-unavailable')!.textContent).toBe('Unavailable')
    expect(one('accounts-unavailable')!.title).toBe('Couldn’t load usage (HTTP 503).')
  })

  it('a registry account billed per token, one with no session yet, and one signed out', () => {
    draw(props(itemOf(troubleSeed(), 'Metered')))
    expect(one('accounts-usage')!.textContent).toBe('Per token')
    expect(one('accounts-usage')!.querySelector(`[title="${PER_TOKEN_LINE}"]`)).not.toBeNull()
    draw(props(itemOf(troubleSeed(), 'Fresh')))
    expect(one('accounts-usage')!.textContent).toBe('No session')
    expect(one('accounts-usage')!.querySelector(`[title="${NO_SESSION_YET_LINE}"]`)).not.toBeNull()
    const onSignInAgain = vi.fn()
    const build = props(itemOf(troubleSeed(), 'Build'), { onSignInAgain })
    draw(build)
    expect(one('accounts-signin-action')!.textContent).toBe('Sign in again')
    expect(usageAside(build)?.text).toBe('Last reading 2 days ago')
    act(() => one('accounts-signin-action')!.querySelector('button')!.click())
    expect(onSignInAgain).toHaveBeenCalledWith({ providerId: 'codex', id: rid(1), source: 'registry' })
  })

  // Lane V2, review finding 5: an account with a session running on it and
  // no reading yet waits for that session's first reading; it never says
  // "No session".
  it('a registry account with a session running and no reading yet: "No reading", on the card and in the bar, waiting for its first reading', () => {
    const fresh = itemOf(troubleSeed(), 'Fresh')
    const session = { id: 's1', name: 'Fresh tab', machine: 'This computer' } as unknown as LedgerItem['sessions'][number]
    for (const running of [{ ...fresh, sessions: [session] }, { ...fresh, entry: { ...fresh.entry, inUse: true } }]) {
      expect(noSessionYet(running)).toEqual({ kind: 'none', text: 'No reading', why: `${WAITING_FIRST_LINE}.` })
      expect(lineFigure(running, NOW, false)).toMatchObject({ kind: 'none', text: 'No reading' })
      draw(props(running))
      expect(one('accounts-no-session-yet')!.textContent).toBe('No reading')
      expect(one('accounts-no-session-yet')!.title).toBe(`${WAITING_FIRST_LINE}.`)
      expect(container.textContent).not.toContain('No session')
    }
    // None running: still "No session".
    expect(noSessionYet(fresh)).toMatchObject({ text: 'No session', why: NO_SESSION_YET_LINE })
  })

  // Review F2c (second round): the button opens Sign in again, which main
  // refuses for this computer's own sign-in and for a blocked account.
  it('a registry account the app may not sign in again (this computer’s own sign-in, or one its provider blocked): "Signed out", and no button', () => {
    const build = itemOf(troubleSeed(), 'Build')
    for (const over of [{ external: true, unverified: true }, { operationalState: 'blocked' as const }, { lifecycle: 'archived' as const }]) {
      draw(props({ ...build, registry: { ...build.registry!, ...over } }))
      expect(one('accounts-signin-action')).toBeNull()
      expect(one('accounts-signed-out')!.textContent).toBe('Signed out')
      expect(container.querySelector('button')).toBeNull()
    }
  })

  it('the first drawing, before a line\'s reading: the meters\' placeholder, never "couldn\'t load"', () => {
    const s = ownerSeed()
    const item = itemOf({ ...s, reading: true, profiles: { ...s.profiles, usage: {} } }, 'Studio')
    draw(props(item, { reading: true }))
    expect(one('accounts-meters-pending')).not.toBeNull()
    expect(one('accounts-unavailable')).toBeNull()
  })

  it('an account the background check read a while ago keeps "Updated <age>" as its source, the heading\'s tooltip', () => {
    const p = props(itemOf(ownerSeed(), 'Research'))
    expect(usageAside(p)).toEqual({ text: 'Last reading 6 min ago', title: 'Updated 6 min ago', live: false })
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

    // PARI42 PR 2, the age of a limit (the main session's ruling): the Accounts page maps the same readings as the
    // strip (readingToBuckets), so a window says the time of ITS limit's reading. The heading shows the time of the
    // newest window, and a line says its own age only when older than that (the table at the end of this file says it
    // for both providers).
    describe('two limits read at different times', () => {
      /** A Codex account's reading of two limits, merged as the session's token_count events are (oldest first). */
      const readTwo = (defaultAt: number, otherAt: number) => {
        const snapshot = (limitId: string, name: string | null, used: number) => ({
          limit_id: limitId, ...(name ? { limit_name: name } : {}),
          secondary: { used_percent: used, window_minutes: 10080, resets_at: Math.floor((NOW + 90 * HOUR) / 1000) },
        })
        const held = mergeRolloutRateLimits(null, snapshot('codex', null, 55), defaultAt, NOW)
        return mergeRolloutRateLimits(held, snapshot('codex_other', 'Other', 12), otherAt, NOW)!
      }
      const seeded = (reading: ReturnType<typeof readTwo>) => build((s) => { s.registry.usage[rid(1)] = { ...view(s), source: 'last-seen', buckets: readingToBuckets(reading), readingAt: reading.readingAt ?? undefined } })
      const ageOf = (label: string) => all('accounts-window').find((l) => l.querySelector('[data-testid="accounts-window-label"]')?.textContent === label)?.querySelector('[data-testid="accounts-window-old"]')?.textContent ?? null

      it('the first 20 hours old and the second just read: "20h old" on the first, none on the second; the heading says the newest time', () => {
        const reading = readTwo(NOW - 20 * HOUR, NOW - 1_000)
        const p = props(seeded(reading))
        draw(p)
        expect(labels()).toEqual(['Weekly', 'Other Weekly'])
        expect(ageOf('Weekly')).toBe('20h old')
        expect(ageOf('Other Weekly')).toBeNull()
        expect(usageAside(p)!.text).toBe('Last reading just now')
      })

      it('the second three hours old: the heading says three hours, so only the first says its own "20h old"', () => {
        const p = props(seeded(readTwo(NOW - 20 * HOUR, NOW - 3 * HOUR)))
        draw(p)
        expect(ageOf('Weekly')).toBe('20h old')
        expect(ageOf('Other Weekly')).toBeNull()
        expect(usageAside(p)!.text).toBe('Last reading 3 h ago')
      })
    })

    it('a balance is the count alone beside its "Credits" label; unlimited reads "Unlimited"', () => {
      draw(props(build(() => {})))
      expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
      draw(props(build((s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: true, unlimited: true, balance: null } } })))
      expect(one('accounts-credits')!.textContent).toBe('CreditsUnlimited')
    })

    // CXF38 part 2 (2.1.3-beta.38): a report of the account's credits alone
    // (no window) is a reading: the cell shows the credits as its figure,
    // with no pie and no bar, and keeps its details row; the card too.
    it('credits and no window: the credits are the figure, no pie, and the details row stays', () => {
      const item = build((s) => { s.registry.usage[rid(1)] = { ...view(s), buckets: [] } })
      draw(props(item))
      expect(one('accounts-credits-figure')?.textContent).toBe(`${count(412)} credits`)
      expect(one('accounts-credits')!.textContent).toBe(`Credits${count(412)}`)
      expect(all('accounts-meter')).toHaveLength(0)
      expect(container.textContent).not.toContain('No limits')
      expect(lineFigure(item, NOW, false)).toEqual({ kind: 'credits', count: count(412) })
      act(() => root.render(<AccountCard item={item} now={NOW} today="2026-12-03" theme="dark" reading={false} selected={false} nameOf={() => 'Work'} onOpen={vi.fn()} onMenu={vi.fn()} onSignIn={vi.fn()} />))
      expect(one('accounts-line-credits')?.textContent).toBe(`${count(412)}credits`)
      expect(all('accounts-card-pie')).toHaveLength(0)
      expect(container.textContent).not.toMatch(/\d%/)
      const unlimited = build((s) => { s.registry.usage[rid(1)] = { ...view(s), buckets: [], credits: { hasCredits: false, unlimited: true, balance: null } } })
      draw(props(unlimited))
      expect(one('accounts-credits-figure')?.textContent).toBe('Unlimited')
      expect(lineFigure(unlimited, NOW, false)).toEqual({ kind: 'credits', count: 'Unlimited' })
      // Credits of none and no window: still no limits, and no row.
      const none = build((s) => { s.registry.usage[rid(1)] = { ...view(s), buckets: [], credits: { hasCredits: false, unlimited: false, balance: 40 } } })
      draw(props(none))
      expect(one('accounts-credits-figure')).toBeNull()
      expect(one('accounts-credits')).toBeNull()
      expect(lineFigure(none, NOW, false)).toMatchObject({ kind: 'none', text: 'No limits' })
    })

    it('no row with nothing to say, a signed-out account or a parked one', () => {
      const cases: Array<[string, (s: Seed) => void]> = [
        ['no credits', (s) => { s.registry.usage[rid(1)] = { ...view(s), credits: { hasCredits: false, unlimited: false, balance: 40 } } }],
        ['signed out', (s) => { s.registry.usage[rid(1)] = { ...view(s), status: 'not-signed-in', source: 'last-seen' } }],
        ['parked', (s) => { s.accounts!.accounts = s.accounts!.accounts.map((a) => (a.id === rid(1) ? { ...a, lifecycle: 'inactive' as const } : a)); s.registry.usage[rid(1)] = { ...view(s), status: 'inactive' } }],
      ]
      for (const [what, change] of cases) {
        draw(props(build(change)))
        expect(one('accounts-credits'), what).toBeNull()
      }
    })
  })
})

describe('the right bar windows: a pie, "N%", hours to the reset under "Resets in" (#534 point 6; lane V2, the approved mockup v2)', () => {
  const iso = (ms: number) => new Date(ms).toISOString()

  it('the hours to a reset are one whole number, rounded up; none once it has passed or cannot be read', () => {
    expect(hoursToReset({ resetsAt: iso(NOW + 13 * HOUR + MIN) }, NOW)).toBe(14)
    expect(hoursToReset({ resetsAt: iso(NOW + 2 * HOUR) }, NOW)).toBe(2)
    expect(hoursToReset({ resetsAt: iso(NOW + 1000) }, NOW)).toBe(1)
    expect(hoursToReset({ resetsAt: iso(NOW - MIN) }, NOW)).toBeNull()
    expect(hoursToReset({ resetsAt: 'not a time' }, NOW)).toBeNull()
  })

  it('each window: its label, a pie at its share in its band, "N%", and the hours, with the exact time as the tooltip and the words for a screen reader; no rail, no dot', () => {
    draw(props(itemOf(ownerSeed(), 'Studio')))
    // Studio's 5h window (16%) does not block: no row of its own.
    expect(labels()).toEqual(['Weekly', 'Opus'])
    expect(one('accounts-windows-head')?.textContent).toBe('Resets in')
    expect(all('account-usage-dot')).toHaveLength(0)
    expect(all('accounts-meter-rail')).toHaveLength(0)
    const pies = all('accounts-window-pie')
    expect(pies.map((m) => m.dataset.used)).toEqual(['29', '33'])
    expect(pies.map((m) => m.dataset.band)).toEqual(['green', 'green'])
    expect(pies.map((m) => m.getAttribute('aria-label'))).toEqual(['Weekly 29% used', 'Opus 33% used'])
    expect(all('accounts-used').map((e) => e.textContent)).toEqual(['29%', '33%'])
    // The week: 8 Dec 11:00 from 3 Dec 14:18 is 116 h 42 m, so 117.
    expect(all('accounts-reset-hours').map((e) => e.textContent)).toEqual(['117', '117'])
    const reset = all('accounts-reset')[0]
    expect(reset.getAttribute('aria-label')).toBe('resets in 117 hours')
    expect(reset.getAttribute('title')).toBe(resetTitle({ resetsAt: iso(on(DEC, 8, 11, 0)) } as never, NOW, false))
    expect(reset.style.color).toBe('var(--text-primary)')
  })

  it('every window\'s label is the mockup\'s one style; a per-model window is still marked as one', () => {
    draw(props(itemOf(ownerSeed(), 'Studio')))
    const [week, opus] = all('accounts-window-label')
    expect([week.textContent, opus.textContent]).toEqual(['Weekly', 'Opus'])
    for (const l of [week, opus]) {
      expect(l.className.split(/\s+/), l.textContent!).toContain('text-[12px]')
      expect(l.style.color, l.textContent!).toBe('var(--text-secondary)')
    }
    expect(opus.dataset.model).toBe('true')
    expect(week.dataset.model).toBe('false')
  })

  it('a used-up 5h window says when it is back, its pie red, the week\'s in its own band; the week past its reset is No reading since reset, never 0%', () => {
    draw(props(itemOf(ownerSeed(), 'Client A')))
    const back = all('accounts-reset')[0]
    expect(back.getAttribute('aria-label')).toBe('back in 5 hours')
    expect(back.dataset.back).toBe('true')
    expect(back.style.color).toBe('var(--text-primary)')
    expect(all('accounts-window-pie').map((p) => [p.dataset.used, p.dataset.band])).toEqual([['100', 'red'], ['45', 'green']])
    const family = itemOf(ownerSeed(), 'Family')
    draw(props({ ...family, row: { ...family.row!, buckets: [weekly(18, NOW - 2 * HOUR)] } }))
    expect(one('accounts-no-reading-since-reset')?.textContent).toBe('No reading since reset')
    expect(all('accounts-used')).toHaveLength(0)
    expect(all('accounts-window-pie')).toHaveLength(0)
    expect(all('accounts-refresh')).toHaveLength(0)
    expect(container.textContent).not.toMatch(/\b0%/)
  })

  // F2 (owner, 12 Dec 2026): the bar, in the state. Refresh is offered only
  // where the caller says so (cards.ts canRefresh); while it runs, the
  // pending figure; another window past its reset says the words and the age.
  it('No reading since reset in the bar: the words and Refresh first, the pending figure while it runs, and another past window with its words and age', () => {
    const research = itemOf(ownerSeed(), 'Research')
    const onRefresh = vi.fn()
    const at = NOW - 4 * DAY
    const item = { ...research, row: { ...research.row!, fetchedAt: at, buckets: [weekly(100, NOW - HOUR), model('Opus', 40, NOW - 2 * HOUR)] } }
    draw(props(item, { refresh: { offered: true, busy: false, onRefresh } }))
    expect(one('accounts-no-reading-since-reset')?.textContent).toBe('No reading since reset')
    expect(one('accounts-no-reading-since-reset')?.title).toBe('No reading since reset · 4 days ago')
    act(() => { one('accounts-refresh')!.click() })
    expect(onRefresh).toHaveBeenCalledTimes(1)
    // The week stands as the state; the per-model window past its reset says so too.
    const past = all('accounts-window').filter((w) => w.dataset.past === 'true')
    expect(past).toHaveLength(1)
    expect(past[0].textContent).toContain('Opus')
    expect(past[0].textContent).toContain('No reading since reset')
    expect(one('accounts-window-age')?.textContent).toBe('4d ago')
    expect(container.textContent).not.toMatch(/\b0%/)
    draw(props(item, { refresh: { offered: false, busy: true, onRefresh } }))
    expect(all('accounts-refresh')).toHaveLength(0)
    expect(one('accounts-meters-pending')).not.toBeNull()
  })
})

// 2.1.3-beta.45 (#904): an old reading keeps its windows as a fresh one draws
// them; its Refresh stands in the Usage heading's line, after the age
// (usageHeadRefresh), so nothing below moves once it is read again.
describe('an old reading in the bar', () => {
  const old = () => {
    const research = itemOf(ownerSeed(), 'Research')
    return { ...research, row: { ...research.row!, fetchedAt: NOW - 8 * HOUR, buckets: [weekly(40, NOW + 2 * DAY)] } }
  }
  const head = () => one('accounts-windows-head')!

  it('gives the heading its Refresh, and the windows keep the head row of a fresh reading', () => {
    const onRefresh = vi.fn()
    draw(props(old()))
    const fresh = [head().className, head().innerHTML]
    const p = props(old(), { refresh: { offered: true, busy: false, onRefresh } })
    draw(p)
    expect(all('accounts-window')).toHaveLength(1)
    expect(one('accounts-no-reading-since-reset')).toBeNull()
    expect(all('accounts-refresh')).toHaveLength(0)
    expect([head().className, head().innerHTML]).toEqual(fresh)
    usageHeadRefresh(p)!()
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('while its read runs, the pending figure under the same head row, one row for each window', () => {
    const p = props(old(), { refresh: { offered: false, busy: true, onRefresh: vi.fn() } })
    draw(p)
    expect(usageHeadRefresh(p)).toBeNull()
    expect(head().textContent).toBe('Resets in')
    expect(all('accounts-meters-pending-row')).toHaveLength(1)
    expect(all('accounts-window')).toHaveLength(0)
  })

  it('a reading with no window to hold a place for shows the pending figure while it is read', () => {
    const research = old()
    draw(props({ ...research, row: { ...research.row!, buckets: [] } }, { refresh: { offered: false, busy: true, onRefresh: vi.fn() } }))
    expect(one('accounts-meters-pending')).not.toBeNull()
    const s = ownerSeed()
    const base = s.registry.usage[rid(1)]!
    s.registry.usage[rid(1)] = { ...base, status: 'ok', source: 'last-seen', readingAt: NOW - 8 * HOUR, buckets: [], credits: { hasCredits: true, unlimited: false } }
    draw(props(itemOf(s, 'Build'), { refresh: { offered: false, busy: true, onRefresh: vi.fn() } }))
    expect(one('accounts-meters-pending')).not.toBeNull()
  })

  it('offered by no one, the heading has none', () => {
    const p = props(old(), { refresh: { offered: false, busy: false, onRefresh: vi.fn() } })
    expect(usageHeadRefresh(p)).toBeNull()
  })

  it('a window past its reset keeps its Refresh on its own row, and the heading has none', () => {
    const research = old()
    const item = { ...research, row: { ...research.row!, buckets: [weekly(100, NOW - HOUR)] } }
    const p = props(item, { refresh: { offered: true, busy: false, onRefresh: vi.fn() } })
    draw(p)
    expect(all('accounts-refresh')).toHaveLength(1)
    expect(usageHeadRefresh(p)).toBeNull()
  })

  it('a reading of credits alone: the heading\'s Refresh, none beside the figure, and one pending line while it is read', () => {
    const s = ownerSeed()
    const base = s.registry.usage[rid(1)]!
    s.registry.usage[rid(1)] = { ...base, status: 'ok', source: 'last-seen', readingAt: NOW - 8 * HOUR, buckets: [], credits: { hasCredits: true, unlimited: false, balance: 40 } }
    const item = itemOf(s, 'Build')
    const p = props(item, { refresh: { offered: true, busy: false, onRefresh: vi.fn() } })
    draw(p)
    expect(one('accounts-credits-figure')).not.toBeNull()
    expect(all('accounts-refresh')).toHaveLength(0)
    expect(usageHeadRefresh(p)).not.toBeNull()
    draw(props(item, { refresh: { offered: false, busy: true, onRefresh: vi.fn() } }))
    expect(one('accounts-meters-pending')).not.toBeNull()
    expect(all('accounts-meters-pending-row')).toHaveLength(0)
  })
})

describe('the line figure: one per account (#534 point 4)', () => {
  const figure = (name: string, s: Seed = ownerSeed()) => lineFigure(itemOf(s, name), NOW, false)

  it('the worst account-wide window, never a per-model one', () => {
    // Lab: 5h 23%, Weekly 59%, Opus 92%: the line says 59%, amber (the one
    // band rule: amber from 50).
    expect(figure('Lab')).toMatchObject({ kind: 'figure', used: 59, label: 'Weekly', rag: 'amber' })
    expect(figure('Client A')).toMatchObject({ kind: 'figure', used: 100, label: '5h', rag: 'red' })
  })

  it('an inactive account says Inactive; a signed-out one and one with no reading say so in a word or two', () => {
    expect(figure('Teaching')).toEqual({ kind: 'inactive' })
    expect(figure('Client C')).toMatchObject({ kind: 'none', text: 'Signed out' })
  })

  // Review F6: the card's figure (AccountCard's CardFigure), as the page
  // draws it; beta.31's line cell is gone.
  const card = (item: LedgerItem) => (
    <AccountCard item={item} now={NOW} today="2026-12-03" theme="dark" reading={false} selected={false} nameOf={() => 'Work'} onOpen={vi.fn()} onMenu={vi.fn()} onSignIn={vi.fn()} />
  )
  it('a card draws the week\'s pie and "N%", or a grey pie and the word with its sentence as the tooltip; never a rail or a spark', () => {
    act(() => root.render(card(itemOf(ownerSeed(), 'Lab'))))
    expect(one('accounts-used')?.textContent).toBe('59%')
    expect(all('account-usage-dot')).toHaveLength(0)
    expect(all('accounts-card-pie').map((p) => [p.dataset.used, p.dataset.band])).toEqual([['59', 'amber']])
    act(() => root.render(card(itemOf(troubleSeed(), 'Client D'))))
    expect(one('accounts-unavailable')?.textContent).toBe('Unavailable')
    expect(one('accounts-unavailable')?.getAttribute('title')).toBe('Couldn’t load usage (HTTP 503).')
    expect(all('accounts-card-pie').map((p) => p.dataset.band)).toEqual(['none'])
    act(() => root.render(card(itemOf(ownerSeed(), 'Teaching'))))
    expect(one('accounts-line-inactive')?.textContent).toBe('Inactive')
    expect(all('accounts-card-pie').map((p) => p.dataset.band)).toEqual(['none'])
    for (const gone of ['accounts-meter', 'accounts-meter-rail', 'accounts-card-spark', 'accounts-spark']) expect(all(gone), gone).toHaveLength(0)
  })

  // Lane V2 fix round, review finding 4: the pie and the card's words ease
  // on the app's motion (styles.css --m, --m-ease), which reduced motion
  // sets to none, as the card's hover lift does; never a fixed time.
  it('the pie and the card\'s words ease on the app\'s motion, which reduced motion stills', () => {
    act(() => root.render(card(itemOf(ownerSeed(), 'Lab'))))
    const parts = [...(all('accounts-card-pie')[0]?.querySelectorAll<SVGElement>('circle') ?? [])]
    expect(parts.map((c) => c.dataset.part)).toEqual(['plate', 'used'])
    for (const c of parts) {
      expect(c.style.transition, c.dataset.part).toContain('var(--m) var(--m-ease)')
      expect(c.style.transition, c.dataset.part).not.toMatch(/\d+ms|cubic-bezier/)
    }
    for (const id of ['accounts-card-head', 'accounts-used', 'accounts-card-reset']) {
      expect(one(id)?.style.transition, id).toBe('opacity var(--m) var(--m-ease)')
    }
  })
})

// PARI42 PR 2, the main session's ruling on the Accounts page: ONE rule for a Claude Code and a Codex account, asked by
// field and never by provider. A window line says its own age only when the time of its own figure is older than the
// time the Usage heading shows, and the heading shows the NEWEST window's time of the reading. So a reading that is
// all of one age says it once, in the heading, and no line repeats it; a window that is older than the heading says its
// own age. (Account freshness, the ordering and the stale judgement keep the reading's own time, as they always did.)
// The heading's hover is the heading's own text: it says the same age as the heading's words, on both providers.
describe('the age on a window line: one rule for both providers', () => {
  type Ages = Record<string, string | null>
  interface Row {
    name: string
    /** The heading, "Live · 30 min ago" or "Last reading 20 h ago". */
    aside: string
    /** A Codex account (Build): its view of the readings, and the heading's hover. */
    codexAccount: (s: Seed) => void
    codexAges: Ages
    codexTitle: string
    /** A Claude Code account (the named seat): its row, and the heading's hover. */
    claudeSeat: string
    claude: (s: Seed) => void
    claudeAges: Ages
    claudeTitle: string
  }
  const reset = on(DEC, 9, 2, 0)
  /** One rollout rate_limits snapshot of a limit, as the session's token_count events carry it. */
  const snapshot = (limitId: string, name: string | null, primary: number | null, secondary: number) => ({
    limit_id: limitId, ...(name ? { limit_name: name } : {}),
    ...(primary !== null ? { primary: { used_percent: primary, window_minutes: 300, resets_at: Math.floor((NOW + 3 * HOUR) / 1000) } } : {}),
    secondary: { used_percent: secondary, window_minutes: 10080, resets_at: Math.floor(reset / 1000) },
  })
  /** The readings of one limit (a 5-hour and a weekly window), or of two (the second's weekly window beside the first's two). */
  const readOne = (at: number) => mergeRolloutRateLimits(null, snapshot('codex', null, 33, 30), at, NOW)!
  const readTwoLimits = (firstAt: number, secondAt: number) => mergeRolloutRateLimits(readOne(firstAt), snapshot('codex_other', 'Other', null, 12), secondAt, NOW)!
  const codexView = (source: 'live' | 'last-seen', reading: ReturnType<typeof readOne>) => (s: Seed) => {
    s.registry.usage[rid(1)] = { ...s.registry.usage[rid(1)]!, source, buckets: readingToBuckets(reading), readingAt: reading.readingAt ?? undefined }
  }
  const claudeRow = (slug: string, fetchedAt: number, buckets?: UsageBucket[]) => (s: Seed) => {
    s.profiles.usage[pid(slug)] = { ...s.profiles.usage[pid(slug)]!, fetchedAt, ...(buckets ? { buckets } : {}) }
  }

  const rows: Row[] = [
    {
      name: 'one limit read 20 hours ago: the heading says so once, no line repeats it',
      aside: 'Last reading 20 h ago',
      codexAccount: codexView('last-seen', readOne(NOW - 20 * HOUR)), codexAges: { Weekly: null }, codexTitle: 'As of 20 h ago, from its latest session',
      claudeSeat: 'Research', claude: claudeRow('res3arch', NOW - 20 * HOUR), claudeAges: { Weekly: null }, claudeTitle: 'Updated 20 h ago',
    },
    {
      name: 'live, a reading 30 minutes old: no line carries an age',
      aside: 'Live · 30 min ago',
      codexAccount: codexView('live', readOne(NOW - 30 * MIN)), codexAges: { Weekly: null }, codexTitle: 'Updated 30 min ago, from its open session',
      claudeSeat: 'Studio', claude: claudeRow('stud10', NOW - 30 * MIN), claudeAges: { Weekly: null, Opus: null }, claudeTitle: 'Live from its open session · 30 min ago',
    },
    {
      name: 'two limits, the first read 20 hours ago and the second just now: the heading is the newest time, "20h old" on the first and nothing on the second',
      aside: 'Last reading just now',
      codexAccount: codexView('last-seen', readTwoLimits(NOW - 20 * HOUR, NOW - 1_000)), codexAges: { Weekly: '20h old', 'Other Weekly': null }, codexTitle: 'As of just now, from its latest session',
      claudeSeat: 'Research', claude: claudeRow('res3arch', NOW - 1_000, [model('Opus', 41, reset), { ...weekly(3, reset), readingAt: NOW - 20 * HOUR }]), claudeAges: { Weekly: '20h old', Opus: null }, claudeTitle: 'Updated just now',
    },
    {
      name: 'two limits, the first read 20 hours ago and the second 3 hours ago: the heading is the newer, so the second\'s line says nothing',
      aside: 'Last reading 3 h ago',
      codexAccount: codexView('last-seen', readTwoLimits(NOW - 20 * HOUR, NOW - 3 * HOUR)), codexAges: { Weekly: '20h old', 'Other Weekly': null }, codexTitle: 'As of 3 h ago, from its latest session',
      claudeSeat: 'Research', claude: claudeRow('res3arch', NOW - 3 * HOUR, [model('Opus', 41, reset), { ...weekly(3, reset), readingAt: NOW - 20 * HOUR }]), claudeAges: { Weekly: '20h old', Opus: null }, claudeTitle: 'Updated 3 h ago',
    },
    {
      name: 'live, two limits, the first read 30 minutes ago and the second just now: the heading and its hover say just now, "30m old" on the first',
      aside: 'Live · just now',
      codexAccount: codexView('live', readTwoLimits(NOW - 30 * MIN, NOW - 1_000)), codexAges: { Weekly: '30m old', 'Other Weekly': null }, codexTitle: 'Updated just now, from its open session',
      claudeSeat: 'Studio', claude: claudeRow('stud10', NOW - 1_000, [model('Opus', 41, reset), { ...weekly(3, reset), readingAt: NOW - 30 * MIN }]), claudeAges: { Weekly: '30m old', Opus: null }, claudeTitle: 'Live from its open session',
    },
    {
      name: 'live, every window read 30 minutes ago: the heading and its hover say 30 minutes, whatever time the reading as a whole carries',
      aside: 'Live · 30 min ago',
      codexAccount: codexView('live', readTwoLimits(NOW - 30 * MIN, NOW - 30 * MIN)), codexAges: { Weekly: null, 'Other Weekly': null }, codexTitle: 'Updated 30 min ago, from its open session',
      claudeSeat: 'Studio', claude: claudeRow('stud10', NOW - 1_000, [{ ...model('Opus', 41, reset), readingAt: NOW - 30 * MIN }, { ...weekly(3, reset), readingAt: NOW - 30 * MIN }]), claudeAges: { Weekly: null, Opus: null }, claudeTitle: 'Live from its open session · 30 min ago',
    },
    {
      name: 'last seen, every window read 3 hours ago or earlier: the heading and its hover say 3 hours, whatever time the reading as a whole carries',
      aside: 'Last reading 3 h ago',
      codexAccount: codexView('last-seen', readTwoLimits(NOW - 20 * HOUR, NOW - 3 * HOUR)), codexAges: { Weekly: '20h old', 'Other Weekly': null }, codexTitle: 'As of 3 h ago, from its latest session',
      claudeSeat: 'Research', claude: claudeRow('res3arch', NOW - 1_000, [{ ...model('Opus', 41, reset), readingAt: NOW - 3 * HOUR }, { ...weekly(3, reset), readingAt: NOW - 20 * HOUR }]), claudeAges: { Weekly: '20h old', Opus: null }, claudeTitle: 'Updated 3 h ago',
    },
  ]

  /** What the cell says: the heading, its hover, and the age (or none) on each line by its label. */
  const said = (item: LedgerItem): { aside: string | undefined; title: string | undefined; ages: Ages } => {
    const p = props(item)
    draw(p)
    return {
      aside: usageAside(p)?.text,
      title: usageAside(p)?.title,
      ages: Object.fromEntries(all('accounts-window').map((l) => [l.querySelector('[data-testid="accounts-window-label"]')?.textContent ?? '', l.querySelector('[data-testid="accounts-window-old"]')?.textContent ?? null])),
    }
  }

  for (const row of rows) {
    it(`Codex: ${row.name}`, () => {
      const s = ownerSeed()
      row.codexAccount(s)
      expect(said(itemOf(s, 'Build'))).toEqual({ aside: row.aside, title: row.codexTitle, ages: row.codexAges })
    })
    it(`Claude Code: ${row.name}`, () => {
      const s = ownerSeed()
      row.claude(s)
      expect(said(itemOf(s, row.claudeSeat))).toEqual({ aside: row.aside, title: row.claudeTitle, ages: row.claudeAges })
    })
  }
})

// The same rule for the two notes a Claude Code account's heading carries when its figures are an estimate: the hover
// says the heading's age, never the reading's own time when every window is older than it.
describe('the heading\'s hover on an estimate: the heading\'s age', () => {
  const reset = on(DEC, 9, 2, 0)
  const kept = (at: number): UsageBucket[] => [{ ...weekly(18, reset), readingAt: at }]

  it('idle, figures an estimate from a reading of 3 hours: the words and the hover both say 3 hours', () => {
    const s = ownerSeed()
    s.profiles.usage[pid('fam1ly')] = { ...s.profiles.usage[pid('fam1ly')]!, fetchedAt: NOW - 1_000, buckets: kept(NOW - 3 * HOUR) }
    expect(usageAside(props(itemOf(s, 'Family')))).toEqual({ text: 'Last reading 3 h ago', title: 'Last reading 3 h ago · estimate', live: false })
  })

  it('in use, waiting for its session\'s first reading, the figures kept from 14 minutes ago: the words and the hover both say 14 minutes', () => {
    const s = troubleSeed()
    s.profiles.usage[pid('w0rk')] = { ...s.profiles.usage[pid('w0rk')]!, fetchedAt: NOW - 1_000, buckets: kept(NOW - 14 * MIN) }
    expect(usageAside(props(itemOf(s, 'Work')))).toEqual({ text: 'Last reading 14 min ago', title: 'Waiting for its session’s first reading · last reading 14 min ago', live: false })
  })
})
