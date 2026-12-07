// @vitest-environment jsdom
/**
 * 2.1.3-beta.31, lane L14 (nubbymong/aicc_planning#534): the date field reads
 * and writes the app's grammar ("9 Dec 2026"), never the machine's locale,
 * refuses what it cannot read with its own reason, and keeps a calendar
 * behind a button.
 *
 * Pinned:
 *  - the grammar it writes, and every form it reads; a day with no year is
 *    the next one;
 *  - each refusal and its reason: a locale date in numbers (it reads two
 *    ways), a day the month does not have, a word that is not a month,
 *    anything else;
 *  - the field gives a day only when it read one, once, and keeps a refused
 *    text for correction;
 *  - the calendar: the button opens the platform's own, starting on the day
 *    in the field, and a pick lands in the grammar; with no calendar, the
 *    text field takes focus.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import {
  DateField, formatAppDate, readAppDate, parseAppDate, localDay, type DateFieldProps,
} from '../../../src/renderer/components/DateField'
import { THROWAWAY_DATE_RE } from '../../../src/shared/account-types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const TODAY = '2026-12-07'
const now = () => new Date(2026, 11, 7, 15, 30)

describe('the grammar it writes', () => {
  it('a day as "9 Dec 2026": no leading zero, the month in three letters, the whole year', () => {
    expect(formatAppDate('2026-12-09')).toBe('9 Dec 2026')
    expect(formatAppDate('2027-01-01')).toBe('1 Jan 2027')
    expect(formatAppDate('2028-02-29')).toBe('29 Feb 2028')
    expect(formatAppDate('2026-09-30')).toBe('30 Sep 2026')
  })

  it('writes nothing for a value that is not a day', () => {
    for (const v of [undefined, '', '2026-13-01', '2027-02-29', '09/12/2026', '2026-1-9']) expect(formatAppDate(v)).toBe('')
  })

  it('reads back every day it writes, three years of them', () => {
    let t = Date.UTC(2026, 0, 1)
    let n = 0
    for (; t < Date.UTC(2029, 0, 1); t += 86_400_000, n++) {
      const day = new Date(t).toISOString().slice(0, 10)
      const shown = formatAppDate(day)
      expect(shown).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/)
      expect(parseAppDate(shown, '2026-01-01')).toBe(day)
    }
    expect(n).toBe(1096)
  })

  it('today is the local calendar\'s day, as stored', () => {
    expect(localDay(new Date(2026, 11, 7, 23, 59))).toBe('2026-12-07')
    expect(localDay(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01')
    expect(THROWAWAY_DATE_RE.test(localDay())).toBe(true)
  })
})

describe('what it reads', () => {
  const day = (t: string) => parseAppDate(t, TODAY)
  it('the grammar, and the ways people write it', () => {
    for (const t of ['9 Dec 2026', '9 dec 2026', '09 Dec 2026', '9 December 2026', '9 DECEMBER 2026', '9 Dec. 2026', '9 Dec, 2026', '  9 Dec 2026  ']) {
      expect(day(t), t).toBe('2026-12-09')
    }
    expect(day('30 Sept 2026')).toBe('2026-09-30')
  })

  it('the day as stored, which is what the calendar gives', () => {
    expect(day('2026-12-09')).toBe('2026-12-09')
  })

  it('a day with no year is the next one, today included', () => {
    expect(day('9 Dec')).toBe('2026-12-09')
    expect(day('7 Dec')).toBe('2026-12-07')
    expect(day('6 Dec')).toBe('2027-12-06')
    expect(day('1 Jan')).toBe('2027-01-01')
    expect(day('29 Feb')).toBe('2028-02-29')
  })
})

describe('what it refuses, each with its own reason', () => {
  const why = (t: string) => {
    const r = readAppDate(t, TODAY)
    expect('refused' in r, t).toBe(true)
    return (r as { refused: string }).refused
  }
  it('a locale date in numbers: it reads two ways', () => {
    for (const t of ['09/12/2026', '12/09/2026', '9/12/2026', '9.12.2026', '09-12-2026', '2026/12/09']) {
      expect(why(t), t).toBe('A date in numbers alone can read two ways. Type it like 9 Dec 2026, or pick it from the calendar.')
    }
  })

  it('a day its month does not have', () => {
    expect(why('31 Feb 2027')).toBe('February 2027 has no day 31. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(why('29 Feb 2027')).toBe('February 2027 has no day 29. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(why('31 Apr')).toBe('April has no day 31. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(why('0 Dec 2026')).toBe('December 2026 has no day 0. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(why('2026-02-30')).toBe('2026-02-30 is not a day on the calendar. Type it like 9 Dec 2026, or pick it from the calendar.')
  })

  it('a word that is not a month', () => {
    expect(why('9 Decembre 2026')).toBe('"Decembre" is not a month. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(why('9 Decxyz 2026')).toBe('"Decxyz" is not a month. Type it like 9 Dec 2026, or pick it from the calendar.')
  })

  it('anything else', () => {
    for (const t of ['Dec 9 2026', 'next Friday', '9th Dec 2026', '9 Dec 26', '9 12 2026']) {
      expect(why(t), t).toBe('This is not a date the field can read. Type it like 9 Dec 2026, or pick it from the calendar.')
    }
  })
})

describe('the field', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    delete (HTMLInputElement.prototype as any).showPicker
  })

  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const text = () => q('date-field-text') as HTMLInputElement
  function draw(props: Partial<DateFieldProps> = {}) {
    const onChange = vi.fn()
    const p: DateFieldProps = { value: undefined, onChange, label: 'The date it drops to the free plan', now, ...props }
    act(() => { root.render(createElement(DateField, p)) })
    return { onChange: (props.onChange ?? onChange) as ReturnType<typeof vi.fn>, rerender: (more: Partial<DateFieldProps>) => act(() => { root.render(createElement(DateField, { ...p, ...more })) }) }
  }
  function type(value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(text(), value)
      text().dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const blur = () => act(() => { text().focus(); text().blur() })
  function key(k: string) {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
    act(() => { text().dispatchEvent(e) })
    return e
  }

  it('shows the stored day in the grammar, and asks for one in words when empty', () => {
    draw({ value: '2026-12-09' })
    expect(text().value).toBe('9 Dec 2026')
    expect(text().getAttribute('aria-label')).toBe('The date it drops to the free plan')
    draw({ value: undefined })
    expect(text().value).toBe('')
    expect(text().getAttribute('placeholder')).toBe('Day Month Year')
  })

  it('reads a typed day on blur, gives it once as stored, and writes it back in the grammar', () => {
    const { onChange } = draw()
    type('9 december')
    blur()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('2026-12-09')
    expect(text().value).toBe('9 Dec 2026')
    blur()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('Enter reads it too, and a blur after it sends nothing more', () => {
    const { onChange } = draw()
    type('1 Jan')
    const e = key('Enter')
    expect(e.defaultPrevented).toBe(true)
    blur()
    expect(onChange.mock.calls).toEqual([['2027-01-01']])
  })

  it('refuses a locale date: gives nothing, keeps the text, says why', () => {
    const { onChange } = draw({ value: '2026-12-20' })
    type('09/12/2026')
    blur()
    expect(onChange).not.toHaveBeenCalled()
    expect(text().value).toBe('09/12/2026')
    expect(text().getAttribute('aria-invalid')).toBe('true')
    const said = q('date-field-refused')!
    expect(said.getAttribute('role')).toBe('alert')
    expect(said.textContent).toBe('A date in numbers alone can read two ways. Type it like 9 Dec 2026, or pick it from the calendar.')
    expect(text().getAttribute('aria-describedby')).toBe(said.id)
    // Corrected, the reason goes and the day is given.
    type('12 Dec 2026')
    blur()
    expect(q('date-field-refused')).toBeNull()
    expect(text().getAttribute('aria-invalid')).toBeNull()
    expect(onChange).toHaveBeenCalledWith('2026-12-12')
  })

  it('a cleared field gives no day', () => {
    const { onChange } = draw({ value: '2026-12-20' })
    type('  ')
    blur()
    expect(onChange).toHaveBeenCalledWith(undefined)
    expect(text().value).toBe('')
  })

  it('Escape keeps a day it can read and lets the surface close; one it cannot is put back and the Escape stops here', () => {
    const { onChange } = draw({ value: '2026-12-20' })
    type('24 Dec')
    expect(key('Escape').defaultPrevented).toBe(false)
    expect(onChange).toHaveBeenCalledWith('2026-12-24')
    type('soon')
    const e = key('Escape')
    expect(e.defaultPrevented).toBe(true)
    // Put back to the day it last gave, not to a text it refused.
    expect(text().value).toBe('24 Dec 2026')
    expect(q('date-field-refused')).toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('a new day from the page replaces what it shows', () => {
    const { rerender } = draw({ value: '2026-12-20' })
    type('09/12/2026')
    blur()
    rerender({ value: '2027-03-01' })
    expect(text().value).toBe('1 Mar 2027')
    expect(q('date-field-refused')).toBeNull()
  })

  it('the calendar opens on the day in the field, and a pick lands in the grammar', () => {
    const opened: string[] = []
    ;(HTMLInputElement.prototype as any).showPicker = function (this: HTMLInputElement) { opened.push(this.value) }
    const { onChange } = draw({ value: '2026-12-20' })
    const pick = q('date-field-pick')!
    expect(pick.getAttribute('aria-label')).toBe('Pick a date')
    expect(pick.getAttribute('title')).toBe('Pick a date')
    type('24 Dec')
    act(() => { pick.click() })
    expect(opened).toEqual(['2026-12-24'])
    const cal = q('date-field-calendar') as HTMLInputElement
    expect(cal.type).toBe('date')
    expect(cal.tabIndex).toBe(-1)
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(cal, '2027-01-15')
      cal.dispatchEvent(new Event('input', { bubbles: true }))
      cal.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(onChange.mock.calls).toEqual([['2027-01-15']])
    expect(text().value).toBe('15 Jan 2027')
  })

  it('with no calendar on this platform, the text field takes focus', () => {
    ;(HTMLInputElement.prototype as any).showPicker = function () { throw new DOMException('no', 'NotSupportedError') }
    draw({ value: '2026-12-20' })
    act(() => { q('date-field-pick')!.click() })
    expect(document.activeElement).toBe(text())
  })
})
