// A date field in the app's own grammar (2.1.3-beta.31,
// nubbymong/aicc_planning#534, lane L14; the approved v3 mockup's throwaway
// date). It shows and writes a day as "9 Dec 2026", never in the machine's
// locale: "09/12/2026" reads two ways, so the field refuses it, and every
// other text it cannot read, saying why. A calendar sits behind a button.
//
// It reads: "9 Dec 2026", the month written out ("9 December 2026"), with
// or without a dot or comma after the month, a leading zero on the day, and
// the day as stored ("2026-12-09", what the calendar gives). A day with no
// year ("9 Dec") is the next one: today, or the first one after.
//
// The value it takes and gives is the day as stored, YYYY-MM-DD
// (THROWAWAY_DATE_RE), or undefined for none. It gives a value only when it
// read one: blur, Enter, Escape and the calendar commit; a text it cannot
// read changes nothing and stays in the field to be corrected.
import React, { useEffect, useId, useRef, useState } from 'react'
import { THROWAWAY_DATE_RE } from '../../shared/account-types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

/** An example in the grammar, for the words that ask for one. */
export const APP_DATE_EXAMPLE = '9 Dec 2026'

const pad = (n: number) => String(n).padStart(2, '0')
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const stored = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`

/** Today on the local calendar, as stored (YYYY-MM-DD). */
export function localDay(now: Date = new Date()): string {
  return stored(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/** A day as stored, in the app's grammar ("9 Dec 2026"); '' for a value
 *  that is not a day. */
export function formatAppDate(day: string | undefined): string {
  if (!day || !THROWAWAY_DATE_RE.test(day)) return ''
  const [y, m, d] = day.split('-').map(Number)
  if (d > daysIn(y, m)) return ''
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** What reading a text gave: the day as stored, or the reason it was refused. */
export type AppDateRead = { day: string } | { refused: string }

/** The month a word names: its three letters, "Sept", or the whole name, in
 *  any case. */
function monthOf(word: string): number | null {
  const w = word.toLowerCase()
  if (w === 'sept') return 9
  for (let i = 0; i < 12; i++) {
    if (w === MONTHS[i].toLowerCase() || w === MONTH_NAMES[i].toLowerCase()) return i + 1
  }
  return null
}

const NUMBERS_ONLY = /^\d{1,4}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{1,4}$/
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/
const WORDS = /^(\d{1,2})\s+([A-Za-z]+)\.?,?(?:\s+(\d{4}))?$/

/**
 * Read what a person typed, against today (`today`, as stored). Pure.
 * Refused, each with its own reason: a date written in numbers alone other
 * than the stored form (it reads two ways), a day its month does not have,
 * a word that is not a month, and anything else that is not a date.
 */
export function readAppDate(text: string, today: string): AppDateRead {
  const t = text.trim()
  const ask = `Type it like ${APP_DATE_EXAMPLE}, or pick it from the calendar.`
  const iso = ISO.exec(t)
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return { refused: `${t} is not a day on the calendar. ${ask}` }
    return { day: stored(y, m, d) }
  }
  if (NUMBERS_ONLY.test(t)) return { refused: `A date in numbers alone can read two ways. ${ask}` }
  const w = WORDS.exec(t)
  if (!w) return { refused: `This is not a date the field can read. ${ask}` }
  const month = monthOf(w[2])
  if (month === null) return { refused: `"${w[2]}" is not a month. ${ask}` }
  const d = Number(w[1])
  const name = MONTH_NAMES[month - 1]
  if (w[3]) {
    const y = Number(w[3])
    if (d < 1 || d > daysIn(y, month)) return { refused: `${name} ${y} has no day ${d}. ${ask}` }
    return { day: stored(y, month, d) }
  }
  // No year: the next such day, today included. 29 Feb waits for a leap year.
  if (d < 1 || d > (month === 2 ? 29 : daysIn(2001, month))) return { refused: `${name} has no day ${d}. ${ask}` }
  const thisYear = Number(today.slice(0, 4))
  for (let y = thisYear; y <= thisYear + 8; y++) {
    if (d > daysIn(y, month)) continue
    const day = stored(y, month, d)
    if (day >= today) return { day }
  }
  return { refused: `${name} has no day ${d}. ${ask}` }
}

/** readAppDate's day, or null when it refused the text. */
export function parseAppDate(text: string, today: string): string | null {
  const r = readAppDate(text, today)
  return 'day' in r ? r.day : null
}

export interface DateFieldProps {
  /** The day as stored (YYYY-MM-DD), or undefined for none. */
  value: string | undefined
  /** Called with the day the person entered, or undefined when they cleared
   *  the field. Never called for a text the field refused. */
  onChange: (day: string | undefined) => void
  /** The field's accessible name ("The date it drops to the free plan"). */
  label: string
  disabled?: boolean
  /** The clock, for a day typed with no year. Tests pass a fixed one. */
  now?: () => Date
  testId?: string
}

export function DateField({ value, onChange, label, disabled, now = () => new Date(), testId = 'date-field' }: DateFieldProps) {
  const [text, setText] = useState(() => formatAppDate(value))
  const [refused, setRefused] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const nativeRef = useRef<HTMLInputElement>(null)
  const refusalId = useId()
  // The value last given or taken, so a new one from outside (the page put
  // another account's day in) replaces what the field shows.
  const known = useRef(value)
  useEffect(() => {
    if (value === known.current) return
    known.current = value
    setText(formatAppDate(value))
    setRefused(null)
  }, [value])

  // Each day is given once: a blur after Enter, or a page that has not yet
  // taken the day back in, does not send it again.
  const give = (day: string | undefined) => {
    if (day === known.current) return
    known.current = day
    onChange(day)
  }

  /** Read the text: give its day, or say why not. True when it read. */
  const commit = (): boolean => {
    const t = text.trim()
    if (t === '') {
      setText('')
      setRefused(null)
      give(undefined)
      return true
    }
    const r = readAppDate(t, localDay(now()))
    if ('refused' in r) {
      setRefused(r.refused)
      return false
    }
    setText(formatAppDate(r.day))
    setRefused(null)
    give(r.day)
    return true
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    } else if (e.key === 'Escape' && !commit()) {
      // A text it cannot read is put back to the day it had, and this Escape
      // stops here; the next one is the surrounding surface's.
      e.preventDefault()
      setText(formatAppDate(known.current))
      setRefused(null)
    }
  }

  const openCalendar = () => {
    const native = nativeRef.current
    if (!native) return
    native.value = parseAppDate(text, localDay(now())) ?? value ?? ''
    try {
      if (typeof native.showPicker !== 'function') throw new Error('no calendar')
      native.showPicker()
    } catch {
      // No calendar here: the person types the day instead.
      inputRef.current?.focus()
    }
  }

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const day = e.target.value
    if (!THROWAWAY_DATE_RE.test(day)) return
    setText(formatAppDate(day))
    setRefused(null)
    give(day)
  }

  return (
    <span className="inline-flex flex-col gap-1 min-w-0" data-testid={testId}>
      <span className="relative inline-flex shrink-0 w-[136px]">
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => { commit() }}
          onKeyDown={onKeyDown}
          disabled={disabled}
          aria-label={label}
          aria-invalid={refused ? true : undefined}
          aria-describedby={refused ? refusalId : undefined}
          placeholder="Day Month Year"
          autoComplete="off"
          spellCheck={false}
          className="w-full h-8 pl-2.5 pr-8 rounded-lg border text-[12.5px] tabular-nums focus-ring-strong transition-colors"
          style={{
            background: 'var(--surface-base)',
            borderColor: refused ? 'var(--status-danger)' : 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
          data-testid={`${testId}-text`}
        />
        <button
          type="button"
          onClick={openCalendar}
          disabled={disabled}
          aria-label="Pick a date"
          title="Pick a date"
          className="absolute top-1 right-1 inline-flex items-center justify-center w-6 h-6 rounded focus-ring transition-colors text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
          data-testid={`${testId}-pick`}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="1.5" y="2.5" width="9" height="8" rx="1" />
            <path d="M1.5 5h9M4 1.25v2M8 1.25v2" />
          </svg>
        </button>
        {/* The calendar: the platform's own, opened from the button. Out of
            sight and out of the tab order; it only carries the day. */}
        <input
          ref={nativeRef}
          type="date"
          tabIndex={-1}
          aria-hidden
          onChange={onPicked}
          className="absolute left-0 bottom-0 w-full h-0 p-0 border-0 opacity-0 pointer-events-none"
          data-testid={`${testId}-calendar`}
        />
      </span>
      {refused && (
        <span id={refusalId} role="alert" className="text-[11px] leading-snug" style={{ color: 'var(--status-danger)' }} data-testid={`${testId}-refused`}>
          {refused}
        </span>
      )}
    </span>
  )
}
